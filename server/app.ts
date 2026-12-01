import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { DatabaseSync } from "node:sqlite";
import {
  authenticatedUser,
  createSession,
  tokenHash,
  type VerifyGoogle,
} from "./auth.ts";
import { getDailyMeals } from "../meal-data/db/meals.ts";
import {
  listPreferences,
  savePreference,
  removePreference,
  updateLikedFood,
  getAllergyProfile,
} from "../meal-data/db/preferences.ts";
import type { SavePreferenceInput } from "../meal-data/design/contracts.ts";
import type { SimilarityProvider } from "../ai-recommendation/src/ai/provider.ts";
import { getRecommendations } from "./recommendations.ts";
import { randomUUID } from "node:crypto";
import { allergyAdvice, saveAllergyProfile } from "./allergies.ts";
import { requestAuthorization, sessionCookie, serveWeb } from "./web.ts";
import {
  listFoodGroups,
  searchFoods,
  createDish,
  describeFood,
} from "./food-catalog.ts";

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384)
      throw new HttpError(413, "INVALID_INPUT", "요청이 너무 커요.");
    chunks.push(chunk);
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error();
    return data as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "INVALID_INPUT", "입력 형식을 확인해 주세요.");
  }
}
function send(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(data));
}
function result(
  res: ServerResponse,
  value: { ok: boolean; data?: unknown; error?: { code: string } },
) {
  const code = value.error?.code;
  const status = value.ok
    ? 200
    : code === "UNAUTHENTICATED"
      ? 401
      : code === "NOT_FOUND"
        ? 404
        : ["CONFLICT", "REVIEW_REQUIRED"].includes(code ?? "")
          ? 409
          : code === "STORAGE_ERROR"
            ? 500
            : 400;
  send(res, value, status);
}

export function createApp(options: {
  db: DatabaseSync;
  verifyGoogle: VerifyGoogle;
  provider?: SimilarityProvider;
  cafeteriaId: string;
  allowedOrigins?: string[];
  googleClientId?: string;
  demoMode?: boolean;
  secureCookies?: boolean;
}) {
  const { db, verifyGoogle, provider, cafeteriaId } = options;
  const loginAttempts = new Map<string, { until: number; count: number }>();
  return createServer(async (req, res) => {
    try {
      const origin = req.headers.origin;
      if (origin) {
        if (!options.allowedOrigins?.includes(origin))
          throw new HttpError(403, "FORBIDDEN", "허용되지 않은 앱 주소예요.");
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Authorization,Content-Type,X-Campus-Client",
        );
        res.setHeader(
          "Access-Control-Allow-Methods",
          "GET,POST,PUT,DELETE,OPTIONS",
        );
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }
      const url = new URL(req.url ?? "/", "http://localhost");
      const route = `${req.method} ${url.pathname}`;
      if (serveWeb(req, res, url.pathname)) return;
      const authorization = requestAuthorization(req);
      if (route === "GET /config") {
        send(res, {
          ok: true,
          data: {
            googleClientId: options.googleClientId ?? "",
            demoMode: options.demoMode === true,
            aiEnabled: Boolean(provider),
            school: "충남도립대학교",
            timeZone: "Asia/Seoul",
          },
        });
        return;
      }
      if (route === "POST /auth/demo") {
        const address = req.socket.remoteAddress;
        if (
          !options.demoMode ||
          !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(address ?? "")
        )
          throw new HttpError(
            404,
            "NOT_FOUND",
            "시연 계정을 사용할 수 없어요.",
          );
        const existing = authenticatedUser(db, authorization);
        if (existing) {
          send(res, { ok: true, data: { user: existing } });
          return;
        }
        const session = createSession(
          db,
          { sub: `demo-${randomUUID()}`, name: "시연 사용자" },
          "local",
        );
        res.setHeader(
          "Set-Cookie",
          sessionCookie(session.token, options.secureCookies),
        );
        send(res, {
          ok: true,
          data: { user: session.user, expiresAt: session.expiresAt },
        });
        return;
      }
      if (route === "GET /health") {
        send(res, { ok: true, data: { status: "ready" } });
        return;
      }
      if (route === "POST /auth/google") {
        const now = Date.now();
        for (const [key, item] of loginAttempts)
          if (item.until < now) loginAttempts.delete(key);
        const key = req.socket.remoteAddress ?? "unknown";
        const attempts = loginAttempts.get(key) ?? {
          count: 0,
          until: now + 60000,
        };
        attempts.count++;
        loginAttempts.set(key, attempts);
        if (attempts.count > 20)
          throw new HttpError(
            429,
            "RATE_LIMIT",
            "잠시 후 다시 로그인해 주세요.",
          );
        const data = await body(req);
        if (
          typeof data.idToken !== "string" ||
          !data.idToken ||
          data.idToken.length > 12000
        )
          throw new HttpError(
            400,
            "INVALID_INPUT",
            "구글 로그인 정보가 필요해요.",
          );
        let identity;
        try {
          identity = await verifyGoogle(data.idToken);
        } catch {
          throw new HttpError(
            401,
            "UNAUTHENTICATED",
            "구글 로그인을 확인하지 못했어요. 다시 시도해 주세요.",
          );
        }
        const session = createSession(db, identity);
        if (req.headers["x-campus-client"] === "web") {
          res.setHeader(
            "Set-Cookie",
            sessionCookie(session.token, options.secureCookies),
          );
          send(res, {
            ok: true,
            data: { user: session.user, expiresAt: session.expiresAt },
          });
        } else send(res, { ok: true, data: session });
        return;
      }
      if (route === "GET /meals") {
        result(
          res,
          getDailyMeals(db, {
            cafeteriaId,
            date: url.searchParams.get("date") ?? "",
          }),
        );
        return;
      }
      if (route === "GET /sync") {
        const sync = db
          .prepare(
            "SELECT source_url,checked_at,updated_at,error FROM sync_state WHERE cafeteria_id=?",
          )
          .get(cafeteriaId);
        const range = db
          .prepare(
            "SELECT MIN(date) AS firstDate,MAX(date) AS lastDate FROM meals WHERE cafeteria_id=?",
          )
          .get(cafeteriaId);
        const dates = db
          .prepare(
            "SELECT DISTINCT date FROM meals WHERE cafeteria_id=? ORDER BY date",
          )
          .all(cafeteriaId)
          .map((row) => row.date);
        send(res, { ok: true, data: { ...sync, ...range, dates } });
        return;
      }
      const user = authenticatedUser(db, authorization);
      if (!user)
        throw new HttpError(401, "UNAUTHENTICATED", "구글 로그인이 필요해요.");
      const ctx = { userId: user.id };
      if (route === "GET /me") {
        send(res, { ok: true, data: user });
        return;
      }
      if (route === "POST /auth/logout") {
        db.prepare("DELETE FROM sessions WHERE token_hash=?").run(
          tokenHash(authorization!.slice(7)),
        );
        res.setHeader("Set-Cookie", sessionCookie("", options.secureCookies));
        send(res, { ok: true, data: null });
        return;
      }
      if (route === "GET /food-groups") {
        send(res, { ok: true, data: listFoodGroups() });
        return;
      }
      if (route === "POST /foods") {
        result(res, createDish(db, (await body(req)).name));
        return;
      }
      if (route === "GET /foods") {
        const query = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
        send(res, { ok: true, data: searchFoods(db, query) });
        return;
      }
      if (route === "GET /preferences") {
        const preferences = listPreferences(db, ctx);
        result(
          res,
          preferences.ok
            ? {
                ok: true,
                data: preferences.data.map((pref) => ({
                  ...pref,
                  food: describeFood(pref.food),
                })),
              }
            : preferences,
        );
        return;
      }
      if (route === "PUT /preferences") {
        result(
          res,
          savePreference(
            db,
            ctx,
            (await body(req)) as unknown as SavePreferenceInput,
          ),
        );
        return;
      }
      if (route === "PUT /preferences/replace") {
        const data = await body(req);
        result(
          res,
          updateLikedFood(db, ctx, {
            previousFoodId: data.previousFoodId as string,
            foodId: data.foodId as string,
          }),
        );
        return;
      }
      if (req.method === "DELETE" && url.pathname.startsWith("/preferences/")) {
        result(
          res,
          removePreference(
            db,
            ctx,
            decodeURIComponent(url.pathname.slice("/preferences/".length)),
          ),
        );
        return;
      }
      if (route === "GET /allergens") {
        send(res, {
          ok: true,
          data: db.prepare("SELECT id,name FROM allergens ORDER BY name").all(),
        });
        return;
      }
      if (route === "GET /allergies") {
        result(res, getAllergyProfile(db, ctx));
        return;
      }
      if (route === "GET /allergy-advice") {
        const meals = getDailyMeals(db, {
          cafeteriaId,
          date: url.searchParams.get("date") ?? "",
        });
        result(
          res,
          meals.ok
            ? { ok: true, data: allergyAdvice(db, user.id, meals.data.meals) }
            : meals,
        );
        return;
      }
      if (route === "PUT /allergies") {
        result(res, saveAllergyProfile(db, ctx, (await body(req)).allergenIds));
        return;
      }
      if (route === "GET /recommendations") {
        // Recommendations and caution labels have separate availability rules.
        result(
          res,
          await getRecommendations(
            db,
            user.id,
            cafeteriaId,
            url.searchParams.get("date") ?? "",
            provider,
          ),
        );
        return;
      }
      if (route === "GET /notifications") {
        const settings = db
          .prepare(
            "SELECT enabled,hour,minute FROM notification_settings WHERE user_id=?",
          )
          .get(user.id);
        send(res, {
          ok: true,
          data: settings ?? { enabled: 0, hour: 8, minute: 0 },
        });
        return;
      }
      if (route === "PUT /devices") {
        const data = await body(req);
        if (
          typeof data.pushToken !== "string" ||
          !/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(
            data.pushToken,
          )
        )
          throw new HttpError(
            400,
            "INVALID_INPUT",
            "기기 알림 토큰을 확인해 주세요.",
          );
        db.prepare(
          `INSERT INTO devices(push_token,user_id,session_hash) VALUES(?,?,?) ON CONFLICT(push_token)
          DO UPDATE SET user_id=excluded.user_id,session_hash=excluded.session_hash`,
        ).run(data.pushToken, user.id, tokenHash(authorization!.slice(7)));
        send(res, { ok: true, data: null });
        return;
      }
      if (route === "PUT /notifications") {
        const data = await body(req);
        if (
          typeof data.enabled !== "boolean" ||
          !Number.isInteger(data.hour) ||
          !Number.isInteger(data.minute) ||
          Number(data.hour) < 0 ||
          Number(data.hour) > 23 ||
          Number(data.minute) < 0 ||
          Number(data.minute) > 59
        )
          throw new HttpError(
            400,
            "INVALID_INPUT",
            "알림 시간을 확인해 주세요.",
          );
        db.prepare(
          `INSERT INTO notification_settings(user_id,enabled,hour,minute) VALUES(?,?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled,hour=excluded.hour,minute=excluded.minute`,
        ).run(
          user.id,
          Number(data.enabled),
          Number(data.hour),
          Number(data.minute),
        );
        send(res, { ok: true, data });
        return;
      }
      throw new HttpError(404, "NOT_FOUND", "요청한 기능을 찾을 수 없어요.");
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const known = error instanceof HttpError;
      send(
        res,
        {
          ok: false,
          error: {
            code: known ? error.code : "SERVER_ERROR",
            message: known
              ? error.message
              : "처리 중 오류가 발생했어요. 다시 시도해 주세요.",
          },
        },
        known ? error.status : 500,
      );
    }
  });
}
