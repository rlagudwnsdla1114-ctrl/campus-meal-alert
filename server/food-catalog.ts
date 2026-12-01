import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import type { Food, Result } from "../meal-data/design/contracts.ts";

export const FOOD_GROUPS = [
  {
    key: "meat",
    name: "고기",
    description: "육류와 조류를 모두 포함",
    examples: "불고기 · 제육 · 치킨",
    parent: null,
  },
  {
    key: "red-meat",
    name: "육류 고기",
    description: "소 · 돼지 · 양고기",
    examples: "불고기 · 돈가스 · 갈비",
    parent: "meat",
  },
  {
    key: "poultry",
    name: "조류 고기",
    description: "닭 · 오리고기",
    examples: "치킨 · 닭갈비 · 오리구이",
    parent: "meat",
  },
  {
    key: "seafood",
    name: "해산물",
    description: "생선 · 해물 요리",
    examples: "생선구이 · 해물파전",
    parent: null,
  },
  {
    key: "vegetables",
    name: "채소",
    description: "나물 · 샐러드 · 채소 반찬",
    examples: "시금치나물 · 채소볶음",
    parent: null,
  },
  {
    key: "eggs",
    name: "달걀",
    description: "계란 · 달걀 요리",
    examples: "계란말이 · 달걀찜",
    parent: null,
  },
  {
    key: "beans",
    name: "두부 · 콩",
    description: "두부 · 콩 요리",
    examples: "두부조림 · 콩자반",
    parent: null,
  },
  {
    key: "noodles",
    name: "면 요리",
    description: "국수 · 면 · 파스타",
    examples: "잔치국수 · 비빔면",
    parent: null,
  },
  {
    key: "rice",
    name: "밥 요리",
    description: "밥 · 볶음밥 · 덮밥",
    examples: "비빔밥 · 카레라이스",
    parent: null,
  },
] as const;

export type GroupKey = (typeof FOOD_GROUPS)[number]["key"];
export const groupId = (key: GroupKey) => `preference-group:${key}`;
export const getGroup = (id: string) =>
  FOOD_GROUPS.find((group) => groupId(group.key) === id);
export const foodNameKey = (name: string) =>
  name.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
const groupAliases: Record<string, GroupKey> = {
  고기전체: "meat",
  육류: "red-meat",
  조류: "poultry",
  야채: "vegetables",
  계란: "eggs",
  해물: "seafood",
  두부콩: "beans",
  면: "noodles",
};

export function describeFood(food: Food) {
  const group = getGroup(food.id);
  return {
    ...food,
    kind: group
      ? ("group" as const)
      : food.id.startsWith("preference-dish:")
        ? ("dish" as const)
        : ("menu" as const),
  };
}

export function listFoodGroups() {
  return FOOD_GROUPS.map((group) => ({
    id: groupId(group.key),
    name: group.name,
    category: "unknown",
    kind: "group",
    description: group.description,
    examples: group.examples,
    parentId: group.parent ? groupId(group.parent) : null,
  }));
}

export function createDish(
  db: DatabaseSync,
  value: unknown,
): Result<ReturnType<typeof describeFood>> {
  if (typeof value !== "string")
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "음식 이름을 입력하세요." },
    };
  const name = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (
    name.length < 2 ||
    name.length > 40 ||
    !/^[\p{L}\p{N} ()&·+./-]+$/u.test(name)
  ) {
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message:
          "음식 이름을 2~40자로 입력하세요. 글자·숫자와 음식명에 쓰는 기호만 사용할 수 있어요.",
      },
    };
  }
  const normalized = foodNameKey(name);
  const group = FOOD_GROUPS.find(
    (item) =>
      foodNameKey(item.name) === normalized ||
      item.key === groupAliases[normalized],
  );
  if (group)
    return {
      ok: true,
      data: describeFood({
        id: groupId(group.key),
        name: group.name,
        category: "unknown",
      }),
    };
  const id = `preference-dish:${createHash("sha256").update(normalized).digest("hex").slice(0, 24)}`;
  // Preference terms are not official school menus. A separate namespace keeps
  // a later school import from adopting a user's spelling or review status.
  db.prepare(
    "INSERT OR IGNORE INTO foods(id,name,normalized_name,review_status) VALUES(?,?,?,'confirmed')",
  ).run(id, name, `preference:dish:${normalized}`);
  const food = db
    .prepare("SELECT id,name,category FROM foods WHERE id=?")
    .get(id) as unknown as Food;
  return { ok: true, data: describeFood(food) };
}

export function initializeFoodCatalog(db: DatabaseSync) {
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const group of FOOD_GROUPS) {
      db.prepare(
        "INSERT OR IGNORE INTO foods(id,name,normalized_name,review_status) VALUES(?,?,?,'confirmed')",
      ).run(groupId(group.key), group.name, `preference:group:${group.key}`);
    }
    for (const name of [
      "불고기",
      "해물파전",
      "제육볶음",
      "돈가스",
      "닭갈비",
      "치킨",
      "비빔밥",
      "김치찌개",
    ])
      createDish(db, name);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function searchFoods(db: DatabaseSync, query: string) {
  const key = foodNameKey(query);
  const matchedGroups = key
    ? listFoodGroups().filter(
        (group) =>
          foodNameKey(
            `${group.name}${group.description}${group.examples}`,
          ).includes(key) || getGroup(group.id)?.key === groupAliases[key],
      )
    : [];
  const escaped = key.replace(/[!%_]/g, "!$&");
  const foods = db
    .prepare(
      `SELECT id,name,category FROM foods
    WHERE id NOT LIKE 'preference-group:%' AND REPLACE(LOWER(name),' ','') LIKE ? ESCAPE '!'
    ORDER BY CASE WHEN REPLACE(LOWER(name),' ','')=? THEN 0 ELSE 1 END,
    CASE WHEN id LIKE 'preference-dish:%' THEN 0 ELSE 1 END, name LIMIT 50`,
    )
    .all(`%${escaped}%`, key) as unknown as Food[];
  return [...matchedGroups, ...foods.map(describeFood)].sort(
    (a, b) =>
      Number(foodNameKey(b.name) === key) - Number(foodNameKey(a.name) === key),
  );
}
