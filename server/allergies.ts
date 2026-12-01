import type { DatabaseSync } from "node:sqlite";
import type {
  AuthContext,
  Result,
  UserAllergyProfile,
} from "../meal-data/design/contracts.ts";
import { getAllergyProfile } from "../meal-data/db/preferences.ts";
import type { MealType } from "../ai-recommendation/src/types.ts";

// A reminder dictionary, not school ingredient data or an allergen-free classifier.
// Reference and limitations: docs/ALLERGY_WARNINGS.md.
const definitions: [string, string, string[]][] = [
  [
    "egg",
    "알류 (달걀 등)",
    ["계란", "달걀", "메추리알", "난류", "알류", "마요네즈"],
  ],
  [
    "milk",
    "우유",
    ["우유", "치즈", "버터", "크림", "유청", "요구르트", "요거트"],
  ],
  ["buckwheat", "메밀", ["메밀", "모밀"]],
  ["peanut", "땅콩", ["땅콩"]],
  [
    "soy",
    "대두 (콩)",
    ["대두", "콩", "두부", "두유", "된장", "간장", "청국장", "유부"],
  ],
  [
    "wheat",
    "밀",
    [
      "밀가루",
      "밀면",
      "빵",
      "국수",
      "파스타",
      "스파게티",
      "우동",
      "라면",
      "수제비",
      "만두",
      "부침",
      "파전",
      "튀김",
      "돈가스",
      "돈까스",
    ],
  ],
  ["mackerel", "고등어", ["고등어"]],
  ["crab", "게", ["꽃게", "대게", "홍게", "게살", "게장", "게탕"]],
  ["shrimp", "새우", ["새우"]],
  [
    "pork",
    "돼지고기",
    [
      "돼지",
      "돈육",
      "돈가스",
      "돈까스",
      "돈채",
      "돈사태",
      "제육",
      "삼겹",
      "족발",
      "보쌈",
      "햄",
      "소시지",
      "비엔나",
      "베이컨",
      "순대",
    ],
  ],
  ["peach", "복숭아", ["복숭아", "피치"]],
  ["tomato", "토마토", ["토마토", "케첩", "케찹"]],
  ["sulfites", "아황산류", ["아황산", "이산화황"]],
  ["walnut", "호두", ["호두"]],
  ["chicken", "닭고기", ["닭", "치킨", "계육"]],
  [
    "beef",
    "쇠고기 (소고기)",
    ["쇠고기", "소고기", "우육", "한우", "육개장", "설렁탕"],
  ],
  ["squid", "오징어", ["오징어", "진미채"]],
  [
    "shellfish",
    "조개류 (굴·전복·홍합 등)",
    [
      "조개",
      "굴소스",
      "굴국",
      "굴전",
      "굴밥",
      "생굴",
      "굴무침",
      "석화",
      "전복",
      "홍합",
      "바지락",
      "꼬막",
      "가리비",
    ],
  ],
  ["pine-nut", "잣", ["잣"]],
  ["sesame", "참깨", ["참깨", "참기름"]],
  ["perilla", "들깨", ["들깨", "들기름"]],
  ["almond", "아몬드", ["아몬드"]],
  ["cashew", "캐슈너트", ["캐슈"]],
];
export const ALLERGEN_CATALOG = definitions.map(([key, name, terms]) => ({
  id: `allergen:${key}`,
  name,
  terms,
}));
export const ALLERGY_NOTICE =
  "알레르기 유발 식품이 포함될 수 있어요. 메뉴 이름만으로는 양념·육수·조리 중 섞임까지 확인할 수 없어요. 주의 표시가 없는 메뉴나 추천 메뉴도 안전을 보장하지 않으니, 먹기 전에 식당에 원재료와 조리 과정을 확인해 주세요.";

export function initializeAllergens(db: DatabaseSync) {
  const insert = db.prepare(
    "INSERT OR IGNORE INTO allergens(id,name) VALUES(?,?)",
  );
  for (const item of ALLERGEN_CATALOG) insert.run(item.id, item.name);
}

export function saveAllergyProfile(
  db: DatabaseSync,
  ctx: AuthContext,
  value: unknown,
): Result<UserAllergyProfile> {
  if (
    !ctx?.userId ||
    !db.prepare("SELECT id FROM users WHERE id=?").get(ctx.userId)
  )
    return {
      ok: false,
      error: { code: "UNAUTHENTICATED", message: "로그인이 필요합니다." },
    };
  if (
    !Array.isArray(value) ||
    value.length > 100 ||
    value.some(
      (id) =>
        typeof id !== "string" ||
        !db.prepare("SELECT id FROM allergens WHERE id=?").get(id),
    )
  )
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "목록의 알레르기 항목을 선택해 주세요.",
      },
    };
  const ids = [...new Set(value as string[])];
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM user_allergens WHERE user_id=?").run(ctx.userId);
    const add = db.prepare(
      "INSERT INTO user_allergens(user_id,allergen_id) VALUES(?,?)",
    );
    for (const id of ids) add.run(ctx.userId, id);
    db.prepare(
      `INSERT INTO user_allergy_profiles(user_id,status) VALUES(?,?)
      ON CONFLICT(user_id) DO UPDATE SET status=excluded.status,updated_at=CURRENT_TIMESTAMP`,
    ).run(ctx.userId, ids.length ? "registered" : "not_set");
    db.exec("COMMIT");
    return getAllergyProfile(db, ctx);
  } catch {
    db.exec("ROLLBACK");
    return {
      ok: false,
      error: {
        code: "STORAGE_ERROR",
        message: "알레르기 항목을 저장하지 못했어요.",
      },
    };
  }
}

export function allergyAdvice(
  db: DatabaseSync,
  userId: string,
  meals: Record<MealType, string[]>,
) {
  const selected = db
    .prepare(
      `SELECT a.id,a.name FROM user_allergens u
    JOIN allergens a ON a.id=u.allergen_id WHERE u.user_id=? ORDER BY a.name`,
    )
    .all(userId)
    .map((row) => ({ id: String(row.id), name: String(row.name) }));
  const warnings: { meal: MealType; menu: string; allergens: string[] }[] = [];
  for (const meal of ["breakfast", "lunch", "dinner"] as MealType[]) {
    for (const menu of meals[meal]) {
      const normalized = menu
        .normalize("NFKC")
        .replace(/\s+/g, "")
        .toLowerCase();
      const matches = selected.filter((item) => {
        const rule = ALLERGEN_CATALOG.find((a) => a.id === item.id);
        const terms = rule?.terms ?? [item.name];
        return (
          normalized === item.name ||
          terms.some((term) => normalized.includes(term)) ||
          (item.id === "allergen:shellfish" && normalized === "굴")
        );
      });
      if (matches.length)
        warnings.push({ meal, menu, allergens: matches.map((a) => a.name) });
    }
  }
  return { selected, notice: selected.length ? ALLERGY_NOTICE : "", warnings };
}
