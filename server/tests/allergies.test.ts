import test from "node:test";
import { once } from "node:events";
import { createApp } from "../app.ts";
import assert from "node:assert/strict";
import { openDatabase } from "../db.ts";
import { createSession } from "../auth.ts";
import {
  ALLERGEN_CATALOG,
  allergyAdvice,
  initializeAllergens,
  saveAllergyProfile,
} from "../allergies.ts";
import {
  getAllergyProfile,
  savePreference,
  removePreference,
} from "../../meal-data/db/preferences.ts";
import { createDish } from "../food-catalog.ts";
import { importCollected } from "../cnsu.ts";
import { getRecommendations } from "../recommendations.ts";

test("식단 일부가 미등록이어도 인증된 회원에게 주의 표시를 제공한다", async () => {
  const db = openDatabase(":memory:");
  db.prepare("INSERT INTO cafeterias VALUES('partial','식당')").run();
  importCollected(
    db,
    [
      {
        date: "2026-12-02",
        meal: "lunch",
        status: "available",
        foods: ["우유"],
        sourceUrl: "test",
      },
    ],
    "partial",
  );
  const session = createSession(db, { sub: "partial" });
  saveAllergyProfile(db, { userId: String(session.user.id) }, [
    "allergen:milk",
  ]);
  const server = createApp({
    db,
    cafeteriaId: "partial",
    verifyGoogle: async () => {
      throw new Error();
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;
  const headers = { Cookie: `campus_session=${session.token}` };
  try {
    assert.equal(
      (await fetch(base + "/allergy-advice?date=2026-12-02")).status,
      401,
    );
    assert.equal(
      (await fetch(base + "/recommendations?date=2026-12-02", { headers }))
        .status,
      409,
    );
    const response = await fetch(base + "/allergy-advice?date=2026-12-02", {
      headers,
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.data.warnings[0].menu, "우유");
    assert.match(result.data.notice, /안전.*보장하지/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test("알레르기 항목 초기화는 기존 등록을 보존하고 반복해도 중복되지 않는다", () => {
  const db = openDatabase(":memory:");
  try {
    db.prepare("INSERT INTO allergens VALUES('legacy','기존 성분')").run();
    initializeAllergens(db);
    initializeAllergens(db);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM allergens").get()!.n,
      ALLERGEN_CATALOG.length + 1,
    );
    assert.ok(db.prepare("SELECT 1 FROM allergens WHERE id='legacy'").get());
  } finally {
    db.close();
  }
});

test("알레르기 저장 검증·중복 제거·해제·회원 격리 및 기존 음식 제외 유지", () => {
  const db = openDatabase(":memory:");
  try {
    const ctx = {
      userId: String(createSession(db, { sub: "allergy-a" }).user.id),
    };
    const other = {
      userId: String(createSession(db, { sub: "allergy-b" }).user.id),
    };
    assert.equal(saveAllergyProfile(db, { userId: "invalid" }, []).ok, false);
    assert.ok(
      saveAllergyProfile(db, ctx, ["allergen:milk", "allergen:milk"]).ok,
    );
    assert.deepEqual(getAllergyProfile(db, ctx), {
      ok: true,
      data: { ...ctx, status: "registered", allergenIds: ["allergen:milk"] },
    });
    for (const invalid of [
      null,
      "milk",
      [3],
      ["missing"],
      ["allergen:egg", "missing"],
    ]) {
      assert.equal(saveAllergyProfile(db, ctx, invalid).ok, false);
      assert.deepEqual(
        getAllergyProfile(db, ctx).ok &&
          allergyAdvice(db, ctx.userId, {
            breakfast: [],
            lunch: [],
            dinner: [],
          }).selected.map((x) => x.id),
        ["allergen:milk"],
      );
    }
    assert.deepEqual(
      allergyAdvice(db, other.userId, { breakfast: [], lunch: [], dinner: [] })
        .selected,
      [],
    );
    const dish = createDish(db, "치즈구이");
    assert.ok(dish.ok);
    assert.ok(
      savePreference(db, ctx, {
        foodId: dish.data.id,
        preference: "disliked",
        reason: "allergy",
        allergenIds: ["allergen:milk"],
      }).ok,
    );
    assert.ok(saveAllergyProfile(db, ctx, []).ok);
    assert.equal(
      db
        .prepare("SELECT reason FROM user_food_preferences WHERE user_id=?")
        .get(ctx.userId)!.reason,
      "allergy",
    );
    assert.deepEqual(
      allergyAdvice(db, ctx.userId, { breakfast: [], lunch: [], dinner: [] })
        .selected,
      [],
    );
    assert.ok(saveAllergyProfile(db, ctx, ["allergen:milk"]).ok);
    assert.ok(removePreference(db, ctx, dish.data.id).ok);
    assert.equal(
      allergyAdvice(db, ctx.userId, { breakfast: [], lunch: [], dinner: [] })
        .selected.length,
      1,
    );
  } finally {
    db.close();
  }
});

test("관련 이름에만 가능성 표시하고, 일치 없는 메뉴에도 안전 판정을 내리지 않는다", () => {
  const db = openDatabase(":memory:");
  try {
    const userId = String(createSession(db, { sub: "warnings" }).user.id);
    saveAllergyProfile(db, { userId }, [
      "allergen:milk",
      "allergen:egg",
      "allergen:wheat",
      "allergen:crab",
      "allergen:shellfish",
    ]);
    const result = allergyAdvice(db, userId, {
      breakfast: ["우유&커피", "계란말이", "모닝빵"],
      lunch: ["꽃게탕", "굴소스야채볶음밥"],
      dinner: ["메밀밥", "백미밥", "베이글"],
    });
    assert.ok(
      result.warnings.some(
        (w) => w.menu === "우유&커피" && w.allergens.includes("우유"),
      ),
    );
    assert.ok(result.warnings.some((w) => w.menu === "계란말이"));
    assert.ok(result.warnings.some((w) => w.menu === "꽃게탕"));
    assert.ok(result.warnings.some((w) => w.menu === "굴소스야채볶음밥"));
    assert.ok(!result.warnings.some((w) => w.menu === "메밀밥"));
    assert.match(
      result.notice,
      /표시가 없는 메뉴나 추천 메뉴도 안전을 보장하지/,
    );
    saveAllergyProfile(db, { userId }, ["allergen:sulfites"]);
    const unknown = allergyAdvice(db, userId, {
      breakfast: ["백미밥"],
      lunch: [],
      dinner: [],
    });
    assert.equal(unknown.warnings.length, 0);
    assert.ok(unknown.notice);
  } finally {
    db.close();
  }
});

test("알레르기 경고는 추천·비선호 제외 메뉴 모두에 전달하며 선호가 없어도 유지된다", async () => {
  const db = openDatabase(":memory:");
  try {
    const userId = String(createSession(db, { sub: "integration" }).user.id);
    db.prepare("INSERT INTO cafeterias VALUES('cafe','식당')").run();
    importCollected(
      db,
      [
        {
          date: "2026-12-02",
          meal: "breakfast",
          status: "closed",
          foods: [],
          sourceUrl: "test",
        },
        {
          date: "2026-12-02",
          meal: "dinner",
          status: "closed",
          foods: [],
          sourceUrl: "test",
        },
        {
          date: "2026-12-02",
          meal: "lunch",
          status: "available",
          foods: ["우유", "계란말이"],
          sourceUrl: "test",
        },
      ],
      "cafe",
    );
    saveAllergyProfile(db, { userId }, ["allergen:milk", "allergen:egg"]);
    let result = await getRecommendations(db, userId, "cafe", "2026-12-02");
    assert.ok(result.ok);
    assert.equal(result.data.recommendations.length, 0);
    assert.equal(result.data.allergyAdvice.warnings.length, 2);
    const milk = db.prepare("SELECT id FROM foods WHERE name='우유'").get()!;
    savePreference(
      db,
      { userId },
      { foodId: String(milk.id), preference: "liked" },
    );
    result = await getRecommendations(db, userId, "cafe", "2026-12-02");
    assert.ok(result.ok);
    assert.ok(result.data.recommendations.some((r) => r.menu === "우유"));
    assert.ok(
      result.data.allergyAdvice.warnings.some((r) => r.menu === "우유"),
    );
    savePreference(
      db,
      { userId },
      {
        foodId: String(milk.id),
        preference: "disliked",
        reason: "allergy",
        allergenIds: ["allergen:milk"],
      },
    );
    result = await getRecommendations(db, userId, "cafe", "2026-12-02");
    assert.ok(result.ok);
    assert.ok(!result.data.recommendations.some((r) => r.menu === "우유"));
    assert.ok(
      result.data.allergyAdvice.warnings.some((r) => r.menu === "우유"),
    );
  } finally {
    db.close();
  }
});
