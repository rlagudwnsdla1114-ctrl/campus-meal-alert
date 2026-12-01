import { openDatabase } from "./db.ts";
import { googleVerifier } from "./auth.ts";
import { createApp } from "./app.ts";
import { GeminiProvider } from "../ai-recommendation/src/ai/geminiProvider.ts";
import { syncCnsu, CAFETERIA_ID } from "./cnsu.ts";
import { deliverNotifications } from "./notifications.ts";
import { CachedProvider } from "./cached-provider.ts";
import { readFileSync } from "node:fs";
import { parseHtml, parsePdf, importCollected } from "./cnsu.ts";

const demoMode = process.argv.includes("--demo");
const port = Number(process.env.PORT ?? 3100);
const host = demoMode ? "127.0.0.1" : (process.env.HOST ?? "127.0.0.1");
const db = openDatabase(demoMode ? ".runtime/demo.db" : process.env.DB_PATH);
const clientIds = [
  process.env.GOOGLE_CLIENT_IDS ?? "",
  process.env.GOOGLE_WEB_CLIENT_ID ?? "",
]
  .join(",")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const provider = process.env.GEMINI_API_KEY
  ? new CachedProvider(
      new GeminiProvider({ model: process.env.GEMINI_MODEL || undefined }),
    )
  : undefined;
db.prepare("INSERT OR IGNORE INTO cafeterias(id,name) VALUES(?,?)").run(
  CAFETERIA_ID,
  "충남도립대학교 학생식당",
);
// 시연은 별도 DB와 과거 공식 식단 스냅샷을 사용합니다. 날짜를 오늘로 바꾸지 않습니다.
if (demoMode && !db.prepare("SELECT 1 FROM meals LIMIT 1").get()) {
  importCollected(
    db,
    parseHtml(
      readFileSync(
        new URL("./tests/fixtures/cnsu-2026-11-16.html", import.meta.url),
        "utf8",
      ),
    ).meals,
  );
  importCollected(
    db,
    await parsePdf(
      readFileSync(
        new URL("./tests/fixtures/cnsu-2026-11-23.pdf", import.meta.url),
      ),
      "https://www.cnsu.ac.kr/univ/unilife/facilities/menu.do",
    ),
  );
}
const server = createApp({
  db,
  verifyGoogle: googleVerifier(clientIds),
  provider,
  cafeteriaId: CAFETERIA_ID,
  googleClientId: process.env.GOOGLE_WEB_CLIENT_ID || clientIds[0],
  demoMode,
  secureCookies: process.env.SECURE_COOKIES === "true",
  allowedOrigins: (
    process.env.ALLOWED_ORIGINS ??
    `http://localhost:${port},http://127.0.0.1:${port}`
  )
    .split(",")
    .map((origin) => origin.trim()),
});
let syncing = false;
async function sync() {
  if (syncing) return;
  syncing = true;
  try {
    const result = await syncCnsu(db);
    console.log(
      `학교 식단 확인: ${result.count}개 끼니, 변경 ${result.changed}, 확인 필요 ${result.warnings.length}건`,
    );
  } catch {
    console.error("학교 식단 갱신 실패: 기존 식단은 유지됩니다.");
  } finally {
    syncing = false;
  }
}
server.listen(port, host, () => {
  console.log(
    `학식 PC ${demoMode ? "시연" : "웹"} 서버: http://localhost:${port}`,
  );
  if (!clientIds.length)
    console.log("구글 로그인은 GOOGLE_CLIENT_IDS 설정 후 사용할 수 있습니다.");
  if (process.env.SYNC_ENABLED !== "false") void sync();
});
const timer = setInterval(
  () => {
    if (process.env.SYNC_ENABLED !== "false") void sync();
  },
  15 * 60 * 1000,
);
timer.unref();
let notifying = false;
const notificationTimer = setInterval(() => {
  if (notifying) return;
  notifying = true;
  void deliverNotifications(db, CAFETERIA_ID, provider)
    .catch(() => console.error("알림 처리 실패"))
    .finally(() => {
      notifying = false;
    });
}, 60000);
notificationTimer.unref();
function stop() {
  clearInterval(timer);
  clearInterval(notificationTimer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
