import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { openDatabase } from "../db.ts";
import { createApp } from "../app.ts";
import { createSession, authenticatedUser } from "../auth.ts";
import {
  parseHtml,
  parsePdf,
  importCollected,
  CAFETERIA_ID,
  type CollectedMeal,
} from "../cnsu.ts";
import { getRecommendations } from "../recommendations.ts";
import { savePreference } from "../../meal-data/db/preferences.ts";
import { getDailyMeals } from "../../meal-data/db/meals.ts";
import { deliverNotifications } from "../notifications.ts";
import { CachedProvider } from "../cached-provider.ts";

const fixture = readFileSync(
  new URL("./fixtures/cnsu-2026-11-16.html", import.meta.url),
  "utf8",
);
function prepared() {
  const db = openDatabase(":memory:");
  db.prepare("INSERT INTO cafeterias VALUES(?,?)").run(
    CAFETERIA_ID,
    "충남도립대학교",
  );
  const collected = parseHtml(fixture).meals;
  importCollected(db, collected);
  return { db, collected };
}
test("학교 실제 HTML: 날짜·끼니 15개, 원문 메뉴와 운영 상태 보존", () => {
  const { db, collected } = prepared();
  assert.equal(collected.length, 15);
  const data = getDailyMeals(db, {
    cafeteriaId: CAFETERIA_ID,
    date: "2026-11-16",
  });
  assert.ok(data.ok);
  assert.ok(data.data.meals.lunch.includes("뿌링클순살치킨"));
  const absent = getDailyMeals(db, {
    cafeteriaId: CAFETERIA_ID,
    date: "2026-11-21",
  });
  assert.ok(absent.ok);
  assert.equal(absent.data.mealStatus.lunch, "not_registered");
  db.close();
});
test("학교 실제 PDF: 열과 행을 보존하여 다음 주 15끼 수집", async () => {
  const meals = await parsePdf(
    readFileSync(new URL("./fixtures/cnsu-2026-11-23.pdf", import.meta.url)),
    "https://www.cnsu.ac.kr/test.pdf",
  );
  assert.equal(meals.length, 15);
  assert.deepEqual(
    meals.find((m) => m.date === "2026-11-23" && m.meal === "lunch")?.foods,
    [
      "백미밥",
      "새우살미역국",
      "돈사태무찜",
      "야채튀김",
      "무말랭이들기름무침",
      "김치",
    ],
  );
  assert.deepEqual(
    meals.find((m) => m.date === "2026-11-27" && m.meal === "dinner")?.foods,
    [
      "백미밥",
      "계란국",
      "미트볼비엔나케첩조림",
      "어묵잡채",
      "파래김자반",
      "김치",
    ],
  );
});
test("빈 셀은 미확인, 명시한 휴무만 휴무, 구조 변경은 오류", () => {
  const revised = fixture.replace(
    "모닝빵<br>딸기잼&amp;버터<br>그린샐러드<br>스크램블에그<br>우유&amp;커피<br> 옥수수스프",
    "휴무",
  );
  assert.equal(parseHtml(revised).meals[0].status, "closed");
  assert.throws(() => parseHtml(fixture.replace("11.16 (월)", "99.99 (월)")));
  assert.throws(() => parseHtml("<html>점검중</html>"));
});
test("식단 재수집: 중복 없이 갱신, 선호 ID 유지, 실패하면 전체 롤백", () => {
  const { db, collected } = prepared();
  const before = db.prepare("SELECT count(*) n FROM meal_items").get()!.n;
  importCollected(db, collected);
  assert.equal(
    db.prepare("SELECT count(*) n FROM meal_items").get()!.n,
    before,
  );
  const user = createSession(db, { sub: "user-a" }).user;
  const food = db.prepare("SELECT id FROM foods WHERE name='백미밥'").get()!;
  assert.ok(
    savePreference(
      db,
      { userId: String(user.id) },
      { foodId: String(food.id), preference: "liked" },
    ).ok,
  );
  const broken = [
    { ...collected[0], foods: ["새로운메뉴"] },
    { ...collected[1], status: "invalid" },
  ] as CollectedMeal[];
  assert.throws(() => importCollected(db, broken));
  assert.equal(
    db.prepare("SELECT id FROM foods WHERE name='새로운메뉴'").get(),
    undefined,
  );
  assert.equal(
    db.prepare("SELECT food_id FROM user_food_preferences").get()!.food_id,
    food.id,
  );
  db.close();
});
test("AI 입력은 미일치 후보만, 정상·잘못된 후보 검증, 싫어요 이후 추천 제외", async () => {
  const { db } = prepared();
  const session = createSession(db, { sub: "a" });
  const userId = String(session.user.id);
  const food = db
    .prepare("SELECT id FROM foods WHERE name='후랑크소시지구이'")
    .get()!;
  savePreference(
    db,
    { userId },
    { foodId: String(food.id), preference: "liked" },
  );
  let calls = 0;
  const provider = {
    compare: async (input: { menus: string[]; liked: string[] }) => {
      calls++;
      assert.ok(input.menus.includes("소세지야채볶음"));
      assert.deepEqual(input.liked, ["후랑크소시지구이"]);
      return JSON.stringify([
        {
          menu: "소세지야채볶음",
          matchedFood: "후랑크소시지구이",
          score: 0.88,
          reason: "소시지 메뉴",
        },
        {
          menu: "없는메뉴",
          matchedFood: "후랑크소시지구이",
          score: 1,
          reason: "잘못된 후보",
        },
      ]);
    },
  };
  const output = await getRecommendations(
    db,
    userId,
    CAFETERIA_ID,
    "2026-11-16",
    provider,
  );
  assert.ok(output.ok);
  assert.equal(output.data.status, "ok");
  assert.equal(output.data.recommendations.length, 1);
  const rec = output.data.recommendations[0];
  assert.equal(rec.menu, "소세지야채볶음");
  assert.notEqual(rec.foodId, food.id);
  assert.equal(rec.type, "similar");
  savePreference(
    db,
    { userId },
    { foodId: rec.foodId, preference: "disliked", reason: "taste_texture" },
  );
  const after = await getRecommendations(
    db,
    userId,
    CAFETERIA_ID,
    "2026-11-16",
    { compare: async () => "[]" },
  );
  assert.ok(after.ok);
  assert.equal(after.data.recommendations.length, 0);
  assert.equal(calls, 1);
  db.close();
});
test("AI 키 없음·형식 오류는 fallback, 빈 정상 응답은 ok", async () => {
  const { db } = prepared();
  const session = createSession(db, { sub: "a" });
  const userId = String(session.user.id);
  const food = db.prepare("SELECT id FROM foods WHERE name='백미밥'").get()!;
  savePreference(
    db,
    { userId },
    { foodId: String(food.id), preference: "liked" },
  );
  for (const provider of [undefined, { compare: async () => "{bad json" }]) {
    const result = await getRecommendations(
      db,
      userId,
      CAFETERIA_ID,
      "2026-11-16",
      provider,
    );
    assert.ok(result.ok);
    assert.equal(result.data.status, "fallback");
    assert.equal(result.data.recommendations.length, 2);
  }
  const empty = await getRecommendations(
    db,
    userId,
    CAFETERIA_ID,
    "2026-11-16",
    { compare: async () => "[]" },
  );
  assert.ok(empty.ok);
  assert.equal(empty.data.status, "ok");
  db.close();
});
test("추천 요청 중 취향이 바뀌면 이전 결과 반환 방지", async () => {
  const { db } = prepared();
  const session = createSession(db, { sub: "a" });
  const userId = String(session.user.id);
  const food = String(
    db.prepare("SELECT id FROM foods WHERE name='백미밥'").get()!.id,
  );
  savePreference(db, { userId }, { foodId: food, preference: "liked" });
  const result = await getRecommendations(
    db,
    userId,
    CAFETERIA_ID,
    "2026-11-16",
    {
      compare: async () => {
        savePreference(
          db,
          { userId },
          { foodId: food, preference: "disliked", reason: "other" },
        );
        return "[]";
      },
    },
  );
  assert.equal(result.ok, false);
  db.close();
});
test("HTTP 통합: 검증된 구글 계정만 로그인, 회원 분리, 취향 CRUD, 로그아웃", async () => {
  const { db } = prepared();
  const server = createApp({
    db,
    cafeteriaId: CAFETERIA_ID,
    verifyGoogle: async (token) => {
      if (!["a", "b"].includes(token)) throw new Error("invalid");
      return { sub: token, name: `회원${token}` };
    },
    provider: { compare: async () => "[]" },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  async function call(
    path: string,
    method = "GET",
    token?: string,
    data?: unknown,
  ) {
    const response = await fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return { status: response.status, body: await response.json() };
  }
  try {
    assert.equal((await call("/preferences")).status, 401);
    assert.equal(
      (await call("/auth/google", "POST", undefined, { idToken: "forged" }))
        .status,
      401,
    );
    const a = (await call("/auth/google", "POST", undefined, { idToken: "a" }))
      .body.data;
    const b = (await call("/auth/google", "POST", undefined, { idToken: "b" }))
      .body.data;
    const food = (
      await call("/foods?q=%EB%B0%B1%EB%AF%B8%EB%B0%A5", "GET", a.token)
    ).body.data[0];
    assert.equal(
      (
        await call("/preferences", "PUT", a.token, {
          foodId: food.id,
          preference: "liked",
          userId: b.user.id,
        })
      ).status,
      200,
    );
    assert.equal(
      (await call("/preferences", "GET", b.token)).body.data.length,
      0,
    );
    assert.equal(
      (await call("/preferences", "GET", a.token)).body.data.length,
      1,
    );
    const rec = (await call("/recommendations?date=2026-11-16", "GET", a.token))
      .body.data;
    assert.ok(
      rec.recommendations.every(
        (r: { foodId: string }) => r.foodId === food.id,
      ),
    );
    await call(`/preferences/${food.id}`, "DELETE", b.token);
    assert.equal(
      (await call("/preferences", "GET", a.token)).body.data.length,
      1,
    );
    await call("/auth/logout", "POST", a.token);
    assert.equal((await call("/me", "GET", a.token)).status, 401);
    const a2 = (await call("/auth/google", "POST", undefined, { idToken: "a" }))
      .body.data;
    assert.equal(a2.user.id, a.user.id);
    assert.equal(
      (await call("/preferences", "GET", a2.token)).body.data.length,
      1,
    );
    assert.equal(
      (
        await call("/preferences", "PUT", a2.token, {
          foodId: food.id,
          preference: "invalid",
        })
      ).status,
      400,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
test("세션 만료와 위조 토큰 차단", () => {
  const db = openDatabase(":memory:");
  const session = createSession(db, { sub: "a" });
  assert.ok(authenticatedUser(db, `Bearer ${session.token}`));
  assert.equal(authenticatedUser(db, "Bearer forged"), undefined);
  db.prepare("UPDATE sessions SET expires_at=0").run();
  assert.equal(authenticatedUser(db, `Bearer ${session.token}`), undefined);
  db.close();
});
test("AI 시간 초과 시 기본 추천 유지", async () => {
  const { db } = prepared();
  const session = createSession(db, { sub: "timeout" });
  const userId = String(session.user.id);
  const foodId = String(
    db.prepare("SELECT id FROM foods WHERE name='백미밥'").get()!.id,
  );
  savePreference(db, { userId }, { foodId, preference: "liked" });
  const result = await getRecommendations(
    db,
    userId,
    CAFETERIA_ID,
    "2026-11-16",
    { compare: () => new Promise(() => {}) },
    { timeoutMs: 10 },
  );
  assert.ok(result.ok);
  assert.equal(result.data.status, "fallback");
  assert.equal(result.data.recommendations.length, 2);
  db.close();
});
test("같은 AI 입력 중복 호출 병합, 다른 취향 입력은 새 요청", async () => {
  let calls = 0;
  const provider = new CachedProvider({
    compare: async () => {
      calls++;
      return "[]";
    },
  });
  await Promise.all([
    provider.compare({ menus: ["메뉴"], liked: ["취향"] }),
    provider.compare({ menus: ["메뉴"], liked: ["취향"] }),
  ]);
  assert.equal(calls, 1);
  await provider.compare({ menus: ["메뉴"], liked: ["다른취향"] });
  assert.equal(calls, 2);
});
test("추천 알림은 같은 날짜·기기에 한 번, 로그아웃한 기기는 제외", async () => {
  const { db } = prepared();
  const session = createSession(db, { sub: "a" });
  const userId = String(session.user.id);
  const food = String(
    db.prepare("SELECT id FROM foods WHERE name='백미밥'").get()!.id,
  );
  savePreference(db, { userId }, { foodId: food, preference: "liked" });
  const sessionRow = db.prepare("SELECT token_hash FROM sessions").get()!;
  db.prepare("INSERT INTO devices VALUES(?,?,?)").run(
    "ExpoPushToken[test]",
    userId,
    sessionRow.token_hash,
  );
  db.prepare("INSERT INTO notification_settings VALUES(?,1,8,0)").run(userId);
  let sent = 0;
  const send = async () => {
    sent++;
    return { status: "ok" as const, id: "test-ticket" };
  };
  const now = new Date("2026-11-16T23:01:00Z"); // 11/17 08:01 KST
  await deliverNotifications(
    db,
    CAFETERIA_ID,
    { compare: async () => "[]" },
    send,
    now,
  );
  await deliverNotifications(
    db,
    CAFETERIA_ID,
    { compare: async () => "[]" },
    send,
    now,
  );
  assert.equal(sent, 1);
  db.prepare("DELETE FROM sessions").run();
  assert.equal(db.prepare("SELECT count(*) n FROM devices").get()!.n, 0);
  await deliverNotifications(
    db,
    CAFETERIA_ID,
    { compare: async () => "[]" },
    send,
    new Date("2026-11-17T23:01:00Z"),
  );
  assert.equal(sent, 1);
  db.close();
});
