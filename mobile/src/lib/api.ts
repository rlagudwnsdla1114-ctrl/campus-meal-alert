export type Meal = "breakfast" | "lunch" | "dinner";
export const mealNames: Record<Meal, string> = {
  breakfast: "아침",
  lunch: "점심",
  dinner: "저녁",
};
export const mealTypes: Meal[] = ["breakfast", "lunch", "dinner"];
export interface User {
  id: string;
  nickname: string;
}
export interface Food {
  id: string;
  name: string;
  category: string;
}
export interface Preference {
  food: Food;
  preference: "liked" | "disliked";
  reason: string | null;
  note: string | null;
  allergenIds: string[];
}
export interface DailyMeals {
  date: string;
  meals: Record<Meal, string[]>;
  mealStatus: Record<
    Meal,
    "available" | "closed" | "unknown" | "not_registered"
  >;
}
export interface Recommendation {
  foodId: string;
  meal: Meal;
  menu: string;
  matchedFood: string;
  reason: string;
  type: string;
  score: number;
}
export interface Recommendations {
  date: string;
  status: "ok" | "fallback";
  recommendations: Recommendation[];
}
export interface SyncStatus {
  source_url?: string;
  checked_at?: string;
  updated_at?: string;
  error?: string;
  firstDate?: string;
  lastDate?: string;
}
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  token?: string | null,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const base = process.env.EXPO_PUBLIC_API_URL;
  if (!base) throw new ApiError("CONFIG", "앱의 서버 주소 설정이 필요해요.");
  const controller = new AbortController();
  const relay = () => controller.abort();
  options.signal?.addEventListener("abort", relay);
  if (options.signal?.aborted) controller.abort();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
      method: options.method ?? "GET",
      signal: controller.signal,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const result = await response.json();
    if (!response.ok || !result.ok)
      throw new ApiError(
        result.error?.code ?? "SERVER_ERROR",
        result.error?.message ?? "서버 요청에 실패했어요.",
      );
    return result.data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      "NETWORK",
      "서버에 연결하지 못했어요. 서버 주소와 네트워크를 확인해 주세요.",
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", relay);
  }
}
export function today() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(
    new Date(),
  );
}
export function shiftDate(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
