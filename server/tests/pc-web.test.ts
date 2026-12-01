import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { openDatabase } from "../db.ts";
import { createApp } from "../app.ts";
import { CAFETERIA_ID, importCollected, parseHtml } from "../cnsu.ts";

async function fixture(demoMode = true) {
  const db = openDatabase(":memory:");
  db.prepare("INSERT INTO cafeterias VALUES(?,?)").run(CAFETERIA_ID, "학교");
  importCollected(
    db,
    parseHtml(
      readFileSync(
        new URL("./fixtures/cnsu-2026-11-16.html", import.meta.url),
        "utf8",
      ),
    ).meals,
  );
  const server = createApp({
    db,
    cafeteriaId: CAFETERIA_ID,
    demoMode,
    googleClientId: "public-client-id",
    allowedOrigins: ["http://localhost:3100"],
    verifyGoogle: async (token) => {
      if (token !== "test-id-token") throw new Error();
      return { sub: "verified-google", name: "구글 회원" };
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as { port: number };
  const url = `http://127.0.0.1:${address.port}`;
  const request = (
    path: string,
    method = "GET",
    data?: unknown,
    cookie?: string,
    headers: Record<string, string> = {},
  ) =>
    fetch(url + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  return {
    db,
    request,
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    },
  };
}

test("PC 정적 화면과 설정: 출처 제한, 비밀키 비노출, 임의 파일 노출 차단", async () => {
  const f = await fixture();
  try {
    const home = await f.request("/");
    assert.equal(home.status, 200);
    assert.match(await home.text(), /오늘의 학식/);
    assert.match(
      home.headers.get("content-security-policy")!,
      /frame-ancestors 'none'/,
    );
    const config = await (await f.request("/config")).json();
    assert.deepEqual(Object.keys(config.data).sort(), [
      "aiEnabled",
      "demoMode",
      "googleClientId",
      "school",
      "timeZone",
    ]);
    assert.equal((await f.request("/.env")).status, 401);
    assert.equal(
      (
        await f.request("/auth/demo", "POST", {}, undefined, {
          Origin: "https://evil.example",
        })
      ).status,
      403,
    );
  } finally {
    await f.close();
  }
});

test("시연 로그인은 명시적 모드에서만 열리고 Google 계정과 분리된다", async () => {
  const production = await fixture(false);
  try {
    assert.equal(
      (await production.request("/auth/demo", "POST", {})).status,
      404,
    );
  } finally {
    await production.close();
  }
  const f = await fixture();
  try {
    const login = await f.request("/auth/demo", "POST", {});
    const response = await login.json();
    assert.equal(response.data.token, undefined);
    const cookie = login.headers.get("set-cookie")!;
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    const me = await (await f.request("/me", "GET", undefined, cookie)).json();
    assert.equal(me.data.id, response.data.user.id);
    assert.equal(
      f.db
        .prepare("SELECT provider FROM auth_accounts WHERE user_id=?")
        .get(me.data.id)!.provider,
      "local",
    );
    const repeated = await (
      await f.request("/auth/demo", "POST", {}, cookie)
    ).json();
    assert.equal(repeated.data.user.id, me.data.id);
  } finally {
    await f.close();
  }
});

test("구글 웹 로그인은 검증 후 HttpOnly 세션 발급, 로그아웃은 세션 폐기", async () => {
  const f = await fixture(false);
  try {
    assert.equal(
      (await f.request("/auth/google", "POST", { idToken: "invalid" })).status,
      401,
    );
    const login = await f.request(
      "/auth/google",
      "POST",
      { idToken: "test-id-token" },
      undefined,
      { "X-Campus-Client": "web" },
    );
    const cookie = login.headers.get("set-cookie")!;
    const data = await login.json();
    assert.equal(data.data.token, undefined);
    assert.equal(data.data.user.nickname, "구글 회원");
    assert.equal(
      (await f.request("/me", "GET", undefined, cookie)).status,
      200,
    );
    const logout = await f.request("/auth/logout", "POST", {}, cookie);
    assert.match(logout.headers.get("set-cookie")!, /Max-Age=0/);
    assert.equal(
      (await f.request("/preferences", "GET", undefined, cookie)).status,
      401,
    );
  } finally {
    await f.close();
  }
});

test("PC 시연 전체 흐름: 검색, 취향 저장, 추천, 싫어요, 사용자 격리, 삭제", async () => {
  const f = await fixture();
  try {
    const a = await f.request("/auth/demo", "POST", {}),
      b = await f.request("/auth/demo", "POST", {});
    const ca = a.headers.get("set-cookie")!,
      cb = b.headers.get("set-cookie")!;
    const foods = await (
      await f.request(
        "/foods?q=" + encodeURIComponent("뿌링클순살치킨"),
        "GET",
        undefined,
        ca,
      )
    ).json();
    const food = foods.data[0];
    assert.ok(food);
    assert.equal(
      (
        await f.request(
          "/preferences",
          "PUT",
          { foodId: food.id, preference: "liked" },
          ca,
        )
      ).status,
      200,
    );
    const rec = await (
      await f.request("/recommendations?date=2026-11-16", "GET", undefined, ca)
    ).json();
    assert.equal(rec.data.recommendations[0].foodId, food.id);
    assert.equal(rec.data.recommendations[0].type, "exact");
    const prefsB = await (
      await f.request("/preferences", "GET", undefined, cb)
    ).json();
    assert.equal(prefsB.data.length, 0);
    assert.equal(
      (
        await f.request(
          "/preferences",
          "PUT",
          {
            foodId: food.id,
            preference: "disliked",
            reason: "taste_texture",
            note: "시연",
          },
          ca,
        )
      ).status,
      200,
    );
    const after = await (
      await f.request("/recommendations?date=2026-11-16", "GET", undefined, ca)
    ).json();
    assert.equal(after.data.recommendations.length, 0);
    const meals = await (await f.request("/meals?date=2026-11-16")).json();
    assert.ok(meals.data.meals.lunch.includes(food.name));
    assert.equal(
      (await f.request(`/preferences/${food.id}`, "DELETE", undefined, ca))
        .status,
      200,
    );
    const prefs = await (
      await f.request("/preferences", "GET", undefined, ca)
    ).json();
    assert.equal(prefs.data.length, 0);
  } finally {
    await f.close();
  }
});

test("PC 알림 설정은 회원별 저장하고 잘못된 시간을 거부한다", async () => {
  const f = await fixture();
  try {
    const a = await f.request("/auth/demo", "POST", {}),
      b = await f.request("/auth/demo", "POST", {});
    const ca = a.headers.get("set-cookie")!,
      cb = b.headers.get("set-cookie")!;
    assert.equal(
      (
        await f.request(
          "/notifications",
          "PUT",
          { enabled: true, hour: 12, minute: 30 },
          ca,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await f.request(
          "/notifications",
          "PUT",
          { enabled: true, hour: 25, minute: 30 },
          ca,
        )
      ).status,
      400,
    );
    const saved = await (
      await f.request("/notifications", "GET", undefined, ca)
    ).json();
    assert.equal(saved.data.hour, 12);
    assert.equal(saved.data.minute, 30);
    const other = await (
      await f.request("/notifications", "GET", undefined, cb)
    ).json();
    assert.equal(other.data.enabled, 0);
  } finally {
    await f.close();
  }
});

test("수집된 날짜 목록은 실제 날짜만 반환하고 없는 날짜를 만들지 않는다", async () => {
  const f = await fixture();
  try {
    const sync = await (await f.request("/sync")).json();
    assert.equal(sync.data.firstDate, "2026-11-16");
    assert.equal(sync.data.lastDate, "2026-11-20");
    assert.equal(sync.data.dates.length, 5);
    assert.equal((await f.request("/meals?date=2026-02-30")).status, 400);
  } finally {
    await f.close();
  }
});
