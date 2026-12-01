import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../db.ts";
import { createApp } from "../app.ts";
import { CAFETERIA_ID, importCollected, parseHtml } from "../cnsu.ts";
import {
  api,
  ApiError,
  type Food,
  type Preference,
  type Recommendations,
  type User,
} from "../../mobile/src/lib/api.ts";

test("모바일 API 실제 HTTP 왕복: 취향 변경·비선호·삭제, 알림, 서버 재시작 후 유지", async () => {
  const directory = mkdtempSync(join(tmpdir(), "campus-flow-"));
  const path = join(directory, "test.db");
  const previousUrl = process.env.EXPO_PUBLIC_API_URL;
  let db = openDatabase(path);
  db.prepare("INSERT INTO cafeterias VALUES(?,?)").run(
    CAFETERIA_ID,
    "테스트 식당",
  );
  importCollected(
    db,
    parseHtml(
      readFileSync(
        new URL("./fixtures/cnsu-2026-11-16.html", import.meta.url),
        "utf8",
      ),
    ).meals,
  );
  const start = async () => {
    // 테스트 서버만 검증기를 주입한다. 실제 구글 로그인 서버는 변경하지 않는다.
    const server = createApp({
      db,
      cafeteriaId: CAFETERIA_ID,
      verifyGoogle: async (token) => {
        if (!["test-a", "test-b"].includes(token)) throw new Error("invalid");
        return { sub: token };
      },
      provider: { compare: async () => "[]" },
      allowedOrigins: ["http://localhost:8081"],
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${address.port}`;
    return server;
  };
  let server = await start();
  const stop = async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
    db.close();
  };
  const login = (idToken: string) =>
    api<{ token: string; user: User }>("/auth/google", null, {
      method: "POST",
      body: { idToken },
    });
  const isError = (code: string) => (error: unknown) =>
    error instanceof ApiError && error.code === code;
  try {
    const a = await login("test-a"),
      b = await login("test-b");
    const [rice] = await api<Food[]>(
      `/foods?q=${encodeURIComponent("백미밥")}`,
      a.token,
    );
    const [kimchi] = await api<Food[]>(
      `/foods?q=${encodeURIComponent("김치")}`,
      a.token,
    );
    assert.ok(rice && kimchi);
    assert.deepEqual(await api<Food[]>("/foods?q=%25", a.token), []);
    await api("/preferences", a.token, {
      method: "PUT",
      body: { foodId: rice.id, preference: "liked" },
    });
    let rec = await api<Recommendations>(
      "/recommendations?date=2026-11-16",
      a.token,
    );
    assert.ok(rec.recommendations.length > 0);
    assert.ok(rec.recommendations.every((r) => r.foodId === rice.id));
    await api("/preferences/replace", a.token, {
      method: "PUT",
      body: { previousFoodId: rice.id, foodId: kimchi.id },
    });
    let prefs = await api<Preference[]>("/preferences", a.token);
    assert.equal(prefs.length, 1);
    assert.equal(prefs[0].food.id, kimchi.id);
    await assert.rejects(
      api("/preferences/replace", a.token, {
        method: "PUT",
        body: { previousFoodId: kimchi.id, foodId: "missing" },
      }),
      isError("NOT_FOUND"),
    );
    assert.equal(
      (await api<Preference[]>("/preferences", a.token))[0].food.id,
      kimchi.id,
    );
    await api("/preferences", a.token, {
      method: "PUT",
      body: { foodId: rice.id, preference: "liked" },
    });
    await api("/preferences", a.token, {
      method: "PUT",
      body: {
        foodId: kimchi.id,
        preference: "disliked",
        reason: "taste_texture",
        note: "검증 메모",
      },
    });
    rec = await api<Recommendations>(
      "/recommendations?date=2026-11-16",
      a.token,
    );
    assert.ok(rec.recommendations.length > 0);
    assert.ok(rec.recommendations.every((r) => r.foodId !== kimchi.id));
    assert.deepEqual(await api<Preference[]>("/preferences", b.token), []);
    await api("/notifications", a.token, {
      method: "PUT",
      body: { enabled: true, hour: 12, minute: 15 },
    });
    await assert.rejects(
      api("/notifications", a.token, {
        method: "PUT",
        body: { enabled: true, hour: 24, minute: 0 },
      }),
      isError("INVALID_INPUT"),
    );
    await api("/devices", a.token, {
      method: "PUT",
      body: { pushToken: "ExpoPushToken[flow_test]" },
    });
    await assert.rejects(
      api("/devices", a.token, {
        method: "PUT",
        body: { pushToken: "invalid" },
      }),
      isError("INVALID_INPUT"),
    );
    assert.ok(
      ((await api("/allergens", a.token)) as { id: string }[]).some(
        (a: { id: string }) => a.id === "allergen:milk",
      ),
    );
    await assert.rejects(
      api("/preferences", a.token, {
        method: "PUT",
        body: {
          foodId: kimchi.id,
          preference: "disliked",
          reason: "allergy",
          allergenIds: [],
        },
      }),
      isError("INVALID_INPUT"),
    );
    assert.equal(
      (
        await fetch(process.env.EXPO_PUBLIC_API_URL + "/health", {
          headers: { Origin: "https://untrusted.example" },
        })
      ).status,
      403,
    );
    await stop();
    db = openDatabase(path);
    server = await start();
    assert.equal((await api<User>("/me", a.token)).id, a.user.id);
    prefs = await api<Preference[]>("/preferences", a.token);
    assert.equal(prefs.length, 2);
    assert.equal(prefs.find((p) => p.food.id === kimchi.id)?.note, "검증 메모");
    assert.deepEqual(await api("/notifications", a.token), {
      enabled: 1,
      hour: 12,
      minute: 15,
    });
    assert.deepEqual(await api("/notifications", b.token), {
      enabled: 0,
      hour: 8,
      minute: 0,
    });
    await api(`/preferences/${encodeURIComponent(kimchi.id)}`, a.token, {
      method: "DELETE",
    });
    assert.equal((await api<Preference[]>("/preferences", a.token)).length, 1);
    await api("/notifications", a.token, {
      method: "PUT",
      body: { enabled: false, hour: 12, minute: 15 },
    });
    assert.equal(
      (await api<{ enabled: number }>("/notifications", a.token)).enabled,
      0,
    );
    await api("/auth/logout", a.token, { method: "POST" });
    await assert.rejects(api("/me", a.token), isError("UNAUTHENTICATED"));
    assert.equal(db.prepare("SELECT count(*) n FROM devices").get()!.n, 0);
    const again = await login("test-a");
    assert.equal(again.user.id, a.user.id);
    assert.equal(
      (await api<Preference[]>("/preferences", again.token))[0].food.id,
      rice.id,
    );
  } finally {
    await stop();
    if (previousUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = previousUrl;
    rmSync(directory, { recursive: true, force: true });
  }
});
