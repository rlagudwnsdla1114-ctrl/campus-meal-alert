import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openDatabase } from "../db.ts";
import { createApp } from "../app.ts";

test("같은 Google 계정의 다른 PC와 재로그인·서버 재시작에서 취향과 알림을 유지한다", async () => {
  const directory = mkdtempSync(join(tmpdir(), "campus-account-"));
  const databasePath = join(directory, "accounts.db");
  let db = openDatabase(databasePath);
  let base = "";
  const start = async () => {
    const server = createApp({
      db,
      cafeteriaId: "test-school",
      secureCookies: true,
      // 서로 다른 PC의 Google ID 토큰도 같은 sub이면 같은 회원이다.
      // 테스트에만 검증기를 주입하며 실제 Google 서명 검증은 바꾸지 않는다.
      verifyGoogle: async (token) => {
        if (["pc-a-token", "pc-b-token", "new-login-token"].includes(token))
          return { sub: "same-google-account", name: "동일 계정" };
        if (token === "other-account-token")
          return { sub: "other-google-account", name: "다른 계정" };
        throw new Error("Invalid test identity");
      },
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    base = `http://127.0.0.1:${address.port}`;
    return server;
  };
  let server = await start();
  const call = async (
    path: string,
    method = "GET",
    cookie?: string,
    data?: unknown,
  ) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Campus-Client": "web",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return {
      status: response.status,
      cookie: response.headers.get("set-cookie"),
      body: await response.json(),
    };
  };
  const stop = async () => {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    db.close();
  };
  try {
    const a = await call("/auth/google", "POST", undefined, {
      idToken: "pc-a-token",
    });
    const b = await call("/auth/google", "POST", undefined, {
      idToken: "pc-b-token",
    });
    const other = await call("/auth/google", "POST", undefined, {
      idToken: "other-account-token",
    });
    assert.equal(a.status, 200);
    assert.equal(b.body.data.user.id, a.body.data.user.id);
    assert.notEqual(other.body.data.user.id, a.body.data.user.id);
    assert.notEqual(a.cookie, b.cookie);
    assert.match(a.cookie!, /HttpOnly; SameSite=Lax;.*Secure/);
    const ca = a.cookie!.split(";")[0];
    const cb = b.cookie!.split(";")[0];
    const co = other.cookie!.split(";")[0];
    assert.equal(
      (
        await call("/allergies", "PUT", undefined, {
          allergenIds: ["allergen:milk"],
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await call("/allergies", "PUT", ca, {
          allergenIds: ["allergen:milk", "allergen:egg"],
          userId: other.body.data.user.id,
        })
      ).status,
      200,
    );
    const allergyProfile = (await call("/allergies", "GET", ca)).body.data;
    assert.deepEqual(
      (await call("/allergies", "GET", cb)).body.data,
      allergyProfile,
    );
    assert.deepEqual(
      (await call("/allergies", "GET", co)).body.data.allergenIds,
      [],
    );
    assert.equal(
      (await call("/allergies", "PUT", ca, { allergenIds: ["missing"] }))
        .status,
      400,
    );
    const liked = await call("/foods", "POST", ca, { name: "해물파전" });
    const excluded = await call("/foods", "POST", ca, { name: "채소" });
    assert.equal(
      (
        await call("/preferences", "PUT", ca, {
          foodId: liked.body.data.id,
          preference: "liked",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("/preferences", "PUT", ca, {
          foodId: excluded.body.data.id,
          preference: "disliked",
          reason: "taste_texture",
          note: "어느 PC에서도 이 메모 유지",
        })
      ).status,
      200,
    );
    await call("/notifications", "PUT", ca, {
      enabled: true,
      hour: 12,
      minute: 10,
    });
    const saved = (await call("/preferences", "GET", ca)).body.data;
    assert.equal(saved.length, 2);
    assert.deepEqual((await call("/preferences", "GET", cb)).body.data, saved);
    assert.deepEqual((await call("/preferences", "GET", co)).body.data, []);
    const notificationSettings = { enabled: 1, hour: 12, minute: 10 };
    assert.deepEqual(
      (await call("/notifications", "GET", cb)).body.data,
      notificationSettings,
    );
    assert.equal((await call("/auth/logout", "POST", ca, {})).status, 200);
    assert.equal((await call("/me", "GET", ca)).status, 401);
    assert.equal((await call("/me", "GET", cb)).status, 200);
    await stop();
    db = openDatabase(databasePath);
    server = await start();
    assert.deepEqual((await call("/preferences", "GET", cb)).body.data, saved);
    const again = await call("/auth/google", "POST", undefined, {
      idToken: "new-login-token",
    });
    const restoredCookie = again.cookie!.split(";")[0];
    assert.deepEqual(
      (await call("/allergies", "GET", restoredCookie)).body.data,
      allergyProfile,
    );
    assert.equal(
      (await call("/allergies", "PUT", restoredCookie, { allergenIds: [] }))
        .status,
      200,
    );
    assert.deepEqual(
      (await call("/allergies", "GET", cb)).body.data.allergenIds,
      [],
    );
    assert.equal(again.body.data.user.id, a.body.data.user.id);
    assert.deepEqual(
      (await call("/preferences", "GET", restoredCookie)).body.data,
      saved,
    );
    assert.deepEqual(
      (await call("/notifications", "GET", restoredCookie)).body.data,
      notificationSettings,
    );
    await call(`/preferences/${liked.body.data.id}`, "DELETE", cb);
    const updated = (await call("/preferences", "GET", restoredCookie)).body
      .data;
    assert.equal(updated.length, 1);
    assert.equal(updated[0].note, "어느 PC에서도 이 메모 유지");
    assert.deepEqual((await call("/preferences", "GET", co)).body.data, []);
  } finally {
    await stop();
    const expectedPrefix = join(resolve(tmpdir()), "campus-account-");
    if (!resolve(directory).startsWith(expectedPrefix))
      throw new Error("Unexpected test directory");
    rmSync(directory, { recursive: true, force: true });
  }
});
