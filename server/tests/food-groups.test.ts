import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { openDatabase } from "../db.ts";
import { createSession } from "../auth.ts";
import { createApp } from "../app.ts";
import { importCollected } from "../cnsu.ts";
import { getRecommendations } from "../recommendations.ts";
import { classifyMenu } from "../group-recommendations.ts";
import {
  createDish,
  groupId,
  initializeFoodCatalog,
  listFoodGroups,
} from "../food-catalog.ts";
import {
  savePreference,
  listPreferences,
} from "../../meal-data/db/preferences.ts";

function fixture() {
  const db = openDatabase(":memory:");
  db.prepare("INSERT INTO cafeterias VALUES('test-cafe','테스트 식당')").run();
  importCollected(
    db,
    [
      {
        date: "2026-12-01",
        meal: "breakfast",
        status: "available",
        foods: ["계란말이", "시금치나물", "김치"],
        sourceUrl: "test",
      },
      {
        date: "2026-12-01",
        meal: "lunch",
        status: "available",
        foods: ["간장불고기", "닭갈비", "해물파전", "콩고기볶음"],
        sourceUrl: "test",
      },
      {
        date: "2026-12-01",
        meal: "dinner",
        status: "available",
        foods: ["돈육김치찌개", "훈제오리", "호박새우살볶음"],
        sourceUrl: "test",
      },
    ],
    "test-cafe",
  );
  const user = {
    id: String(createSession(db, { sub: "group-test-user" }).user.id),
  };
  function preference(foodId: string, kind: "liked" | "disliked" = "liked") {
    assert.ok(
      savePreference(
        db,
        { userId: user.id },
        kind === "liked"
          ? { foodId, preference: "liked" }
          : { foodId, preference: "disliked", reason: "taste_texture" },
      ).ok,
    );
  }
  const recommend = () =>
    getRecommendations(db, user.id, "test-cafe", "2026-12-01");
  return { db, user, preference, recommend };
}

test("큰 분류: 육류와 조류의 상하 관계, 해산물과 채소 구분", () => {
  assert.deepEqual(
    [...classifyMenu("불맛숙주간장불고기")],
    ["red-meat", "meat"],
  );
  assert.deepEqual([...classifyMenu("오리불고기")], ["poultry", "meat"]);
  assert.ok(classifyMenu("뿌링클순살치킨").has("poultry"));
  assert.ok(classifyMenu("해물파전").has("seafood"));
  assert.ok(classifyMenu("시금치나물").has("vegetables"));
  assert.ok(!classifyMenu("호박새우살볶음").has("vegetables"));
  assert.ok(!classifyMenu("참치샐러드").has("meat"));
  assert.ok(!classifyMenu("콩고기볶음").has("meat"));
  assert.ok(!classifyMenu("비건함박스테이크").has("meat"));
  assert.ok(!classifyMenu("두부스테이크").has("meat"));
  assert.ok(!classifyMenu("계란장조림").has("meat"));
  assert.ok(!classifyMenu("표고탕수육").has("meat"));
  assert.ok(classifyMenu("너비아니구이").has("red-meat"));
  assert.equal(classifyMenu("오늘의특선").size, 0);
});

test("고기 선호는 실제 육류·조류 메뉴를 추천하고 foodId를 유지한다", async () => {
  const f = fixture();
  try {
    f.preference(groupId("meat"));
    const result = await f.recommend();
    assert.ok(result.ok);
    assert.deepEqual(
      result.data.recommendations.map((item) => item.menu).sort(),
      ["간장불고기", "닭갈비", "돈육김치찌개", "훈제오리"].sort(),
    );
    for (const item of result.data.recommendations) {
      assert.equal(item.type, "group");
      assert.equal(item.matchedFood, "고기");
      assert.equal(
        f.db.prepare("SELECT name FROM foods WHERE id=?").get(item.foodId)!
          .name,
        item.menu,
      );
      assert.ok(!item.foodId.startsWith("preference-group:"));
    }
  } finally {
    f.db.close();
  }
});

test("큰 분류와 음식 이름을 함께 골라도 중복 없이 더 구체적인 근거를 표시한다", async () => {
  const f = fixture();
  try {
    f.preference(groupId("meat"));
    f.preference(groupId("poultry"));
    const food = createDish(f.db, "불고기");
    assert.ok(food.ok);
    f.preference(food.data.id);
    const result = await f.recommend();
    assert.ok(result.ok);
    const items = result.data.recommendations;
    assert.equal(items.length, 4);
    assert.equal(
      items.find((item) => item.menu === "간장불고기")!.type,
      "partial",
    );
    assert.equal(
      items.find((item) => item.menu === "간장불고기")!.matchedFood,
      "불고기",
    );
    assert.equal(
      items.find((item) => item.menu === "닭갈비")!.matchedFood,
      "조류 고기",
    );
  } finally {
    f.db.close();
  }
});

test("상위 분류 선호와 하위 분류 제외, 개별 메뉴 제외 모두 비선호가 우선한다", async () => {
  const f = fixture();
  try {
    f.preference(groupId("meat"));
    f.preference(groupId("poultry"), "disliked");
    const chicken = createDish(f.db, "닭갈비");
    assert.ok(chicken.ok);
    f.preference(chicken.data.id);
    const beefId = String(
      f.db.prepare("SELECT id FROM foods WHERE name='간장불고기'").get()!.id,
    );
    f.preference(beefId, "disliked");
    const result = await f.recommend();
    assert.ok(result.ok);
    assert.deepEqual(
      result.data.recommendations.map((item) => item.menu),
      ["돈육김치찌개"],
    );
    assert.deepEqual(
      result.data.excludedMenus.map((item) => item.menu).sort(),
      ["간장불고기", "닭갈비", "훈제오리"].sort(),
    );
    assert.equal(
      result.data.excludedMenus.find((item) => item.menu === "간장불고기")!
        .foodId,
      beefId,
    );
    assert.equal(
      f.db
        .prepare("SELECT count(*) n FROM meal_items WHERE food_id=?")
        .get(beefId)!.n,
      1,
    );
    f.preference(groupId("meat"), "disliked");
    const excluded = await f.recommend();
    assert.ok(excluded.ok);
    assert.equal(excluded.data.recommendations.length, 0);
    f.preference(groupId("meat"));
    f.preference(groupId("vegetables"), "disliked");
    const vegetableExcluded = await f.recommend();
    assert.ok(vegetableExcluded.ok);
    assert.ok(
      vegetableExcluded.data.excludedMenus.some((item) => item.menu === "김치"),
    );
    assert.ok(
      !vegetableExcluded.data.excludedMenus.some(
        (item) => item.menu === "돈육김치찌개",
      ),
    );
    assert.ok(
      vegetableExcluded.data.recommendations.some(
        (item) => item.menu === "돈육김치찌개",
      ),
    );
  } finally {
    f.db.close();
  }
});

test("분류와 직접 입력 음식 초기화는 반복 가능하고 공식 메뉴를 변경하지 않는다", () => {
  const f = fixture();
  try {
    f.preference(groupId("vegetables"));
    const a = createDish(f.db, "해물 파전"),
      b = createDish(f.db, "해물파전");
    assert.ok(a.ok && b.ok);
    assert.equal(a.data.id, b.data.id);
    const original = f.db
      .prepare(
        "SELECT f.id,f.name FROM foods f JOIN meal_items i ON i.food_id=f.id WHERE f.name='해물파전'",
      )
      .get()!;
    assert.notEqual(a.data.id, original.id);
    const count = f.db.prepare("SELECT count(*) n FROM foods").get()!.n;
    initializeFoodCatalog(f.db);
    assert.equal(f.db.prepare("SELECT count(*) n FROM foods").get()!.n, count);
    const saved = listPreferences(f.db, { userId: f.user.id });
    assert.ok(saved.ok);
    assert.equal(saved.data[0].food.id, groupId("vegetables"));
    const alias = createDish(f.db, "육류고기");
    assert.ok(alias.ok);
    assert.equal(alias.data.id, groupId("red-meat"));
    assert.equal(createDish(f.db, "<script>alert(1)</script>").ok, false);
    assert.equal(createDish(f.db, "a".repeat(41)).ok, false);
    assert.equal(
      listFoodGroups().find((item) => item.id === groupId("poultry"))!.parentId,
      groupId("meat"),
    );
  } finally {
    f.db.close();
  }
});

test("PC API: 분류 검색, 직접 음식 등록·교체·삭제와 회원별 분리", async () => {
  const f = fixture();
  const server = createApp({
    db: f.db,
    cafeteriaId: "test-cafe",
    demoMode: true,
    verifyGoogle: async () => {
      throw new Error();
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const request = (path: string, method = "GET", data?: unknown, cookie = "") =>
    fetch(url + path, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  try {
    assert.equal(
      (await request("/foods", "POST", { name: "해물파전" })).status,
      401,
    );
    const login = await request("/auth/demo", "POST", {});
    const cookie = login.headers.get("set-cookie")!;
    const groupResponse = await (
      await request("/food-groups", "GET", undefined, cookie)
    ).json();
    assert.equal(groupResponse.data.length, 9);
    const query = await (
      await request(
        "/foods?q=" + encodeURIComponent("조류"),
        "GET",
        undefined,
        cookie,
      )
    ).json();
    assert.equal(query.data[0].kind, "group");
    const exactDish = await (
      await request(
        "/foods?q=" + encodeURIComponent("불고기"),
        "GET",
        undefined,
        cookie,
      )
    ).json();
    assert.equal(exactDish.data[0].name, "불고기");
    assert.equal(exactDish.data[0].kind, "dish");
    await request(
      "/preferences",
      "PUT",
      { foodId: groupId("meat"), preference: "liked" },
      cookie,
    );
    const created = await (
      await request("/foods", "POST", { name: "들깨칼국수" }, cookie)
    ).json();
    assert.equal(created.data.kind, "dish");
    const replace = await request(
      "/preferences/replace",
      "PUT",
      { previousFoodId: groupId("meat"), foodId: created.data.id },
      cookie,
    );
    assert.equal(replace.status, 200);
    const saved = await (
      await request("/preferences", "GET", undefined, cookie)
    ).json();
    assert.equal(saved.data[0].food.kind, "dish");
    assert.equal(saved.data[0].food.name, "들깨칼국수");
    const other = await request("/auth/demo", "POST", {});
    const isolated = await (
      await request(
        "/preferences",
        "GET",
        undefined,
        other.headers.get("set-cookie")!,
      )
    ).json();
    assert.equal(isolated.data.length, 0);
    assert.equal(
      (await request("/foods", "POST", { name: "x" }, cookie)).status,
      400,
    );
    assert.equal(
      (
        await request(
          "/preferences/" + encodeURIComponent(created.data.id),
          "DELETE",
          undefined,
          cookie,
        )
      ).status,
      200,
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    f.db.close();
  }
});

test("AI 대기 중 분류 취향이 바뀌면 이전 추천을 반환하지 않는다", async () => {
  const f = fixture();
  try {
    const food = createDish(f.db, "탕수육");
    assert.ok(food.ok);
    f.preference(food.data.id);
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    let finish!: (value: string) => void;
    const pending = getRecommendations(
      f.db,
      f.user.id,
      "test-cafe",
      "2026-12-01",
      {
        compare: async () => {
          started();
          return new Promise<string>((resolve) => {
            finish = resolve;
          });
        },
      },
    );
    await entered;
    f.preference(groupId("meat"), "disliked");
    finish("[]");
    const result = await pending;
    assert.ok(!result.ok);
    assert.equal(result.error.code, "CONFLICT");
  } finally {
    f.db.close();
  }
});
