import { openDatabase } from "./db.ts";
import { googleVerifier } from "./auth.ts";
import { createApp } from "./app.ts";
import { GeminiProvider } from "../ai-recommendation/src/ai/geminiProvider.ts";
import { syncCnsu, CAFETERIA_ID } from "./cnsu.ts";
import { deliverNotifications } from "./notifications.ts";
import { CachedProvider } from "./cached-provider.ts";

const db = openDatabase(process.env.DB_PATH);
const clientIds = (process.env.GOOGLE_CLIENT_IDS ?? "")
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
const server = createApp({
  db,
  verifyGoogle: googleVerifier(clientIds),
  provider,
  cafeteriaId: CAFETERIA_ID,
  allowedOrigins: (
    process.env.ALLOWED_ORIGINS ?? "http://localhost:8081"
  ).split(","),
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
server.listen(
  Number(process.env.PORT ?? 3000),
  process.env.HOST ?? "127.0.0.1",
  () => {
    console.log("학식앱 개발 서버 준비 완료");
    if (!clientIds.length)
      console.log(
        "구글 로그인은 GOOGLE_CLIENT_IDS 설정 후 사용할 수 있습니다.",
      );
    if (process.env.SYNC_ENABLED !== "false") void sync();
  },
);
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
