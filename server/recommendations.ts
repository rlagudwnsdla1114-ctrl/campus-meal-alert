import type { DatabaseSync } from "node:sqlite";
import type { SimilarityProvider } from "../ai-recommendation/src/ai/provider.ts";
import type {
  MealType,
  Recommendation,
} from "../ai-recommendation/src/types.ts";
import { parseResponse } from "../ai-recommendation/src/ai/parseResponse.ts";
import { allergyAdvice } from "./allergies.ts";
import { getRecommendationInput } from "../meal-data/db/recommendation-input.ts";
import { listPreferences } from "../meal-data/db/preferences.ts";
import {
  prepareGroupPreferences,
  type GroupRecommendation,
} from "./group-recommendations.ts";
import {
  prepareComparison,
  finalizeRecommendations,
} from "../meal-data/recommendation/core.ts";

export async function getRecommendations(
  db: DatabaseSync,
  userId: string,
  cafeteriaId: string,
  date: string,
  provider?: SimilarityProvider,
  options: { timeoutMs?: number } = {},
) {
  const input = getRecommendationInput(db, { userId }, { cafeteriaId, date });
  if (!input.ok) return input;
  const preferences = listPreferences(db, { userId });
  if (!preferences.ok) return preferences;
  const grouped = prepareGroupPreferences(input.data, preferences.data);
  const prepared = prepareComparison(grouped.input);
  for (const meal of ["breakfast", "lunch", "dinner"] as MealType[]) {
    prepared.aiInput.meals[meal] = prepared.aiInput.meals[meal].filter(
      (menu) =>
        !grouped.recommendations.some(
          (item) => item.meal === meal && item.menu === menu,
        ),
    );
  }
  const menus = [...new Set(Object.values(prepared.aiInput.meals).flat())];
  let status: "ok" | "fallback" = "ok";
  const candidates: Recommendation[] = [];
  if (menus.length && prepared.aiInput.liked.length) {
    try {
      if (!provider) throw new Error("AI provider unavailable");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const raw = await Promise.race([
        provider.compare({ menus, liked: prepared.aiInput.liked }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("AI timeout")),
            options.timeoutMs ?? 10000,
          );
        }),
      ]).finally(() => clearTimeout(timer));
      const parsed = parseResponse(raw, menus, prepared.aiInput.liked);
      if (!parsed) throw new Error("Invalid AI response");
      for (const meal of ["breakfast", "lunch", "dinner"] as MealType[]) {
        for (const item of parsed) {
          if (prepared.aiInput.meals[meal].includes(item.menu))
            candidates.push({ ...item, meal, type: "similar" });
        }
      }
    } catch {
      status = "fallback";
    }
  }
  // AI 요청 중 취향/식단이 바뀌었다면 이전 입력으로 추천을 저장하거나 반환하지 않는다.
  const current = getRecommendationInput(db, { userId }, { cafeteriaId, date });
  if (!current.ok) return current;
  if (JSON.stringify(current.data) !== JSON.stringify(input.data)) {
    return {
      ok: false as const,
      error: {
        code: "CONFLICT",
        message: "식단이나 취향이 변경됐어요. 다시 조회해 주세요.",
      },
    };
  }
  const rows = db
    .prepare(
      `SELECT m.meal_type,f.id,f.name FROM meals m
    JOIN meal_items i ON i.meal_id=m.id JOIN foods f ON f.id=i.food_id
    WHERE m.cafeteria_id=? AND m.date=?`,
    )
    .all(cafeteriaId, date);
  const combined: (Recommendation | GroupRecommendation)[] =
    finalizeRecommendations(grouped.input, candidates);
  for (const item of grouped.recommendations) {
    if (
      !combined.some(
        (previous) =>
          previous.meal === item.meal && previous.menu === item.menu,
      )
    )
      combined.push(item);
  }
  const order: MealType[] = ["breakfast", "lunch", "dinner"];
  combined.sort(
    (a, b) =>
      order.indexOf(a.meal) - order.indexOf(b.meal) ||
      b.score - a.score ||
      a.menu.localeCompare(b.menu, "ko"),
  );
  const recommendations = combined.map((item) => {
    const food = rows.find(
      (row) => row.meal_type === item.meal && row.name === item.menu,
    );
    if (!food) throw new Error("Recommendation food mapping failed");
    return { ...item, foodId: String(food.id) };
  });
  const excludedMenus = rows
    .filter((row) =>
      grouped.excludedMenus.some(
        (item) => item.meal === row.meal_type && item.menu === row.name,
      ),
    )
    .map((row) => ({
      meal: row.meal_type as MealType,
      menu: String(row.name),
      foodId: String(row.id),
    }));
  return {
    ok: true as const,
    data: {
      date,
      status,
      recommendations,
      excludedMenus,
      allergyAdvice: allergyAdvice(db, userId, current.data.meals),
    },
  };
}
