import type { DatabaseSync } from "node:sqlite";
import type { SimilarityProvider } from "../ai-recommendation/src/ai/provider.ts";
import { getRecommendations } from "./recommendations.ts";
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: { date: string };
  channelId: string;
}
export interface PushTicket {
  status: "ok" | "error";
  id?: string;
  details?: { error?: string };
}
export type SendPush = (message: PushMessage) => Promise<PushTicket>;
export const sendExpo: SendPush = async (message) => {
  const response = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.EXPO_ACCESS_TOKEN
        ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` }
        : {}),
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Push request failed");
  const result = (await response.json()) as { data: PushTicket };
  if (!result.data || !["ok", "error"].includes(result.data.status))
    throw new Error("Invalid push response");
  return result.data;
};
export async function deliverNotifications(
  db: DatabaseSync,
  cafeteriaId: string,
  provider?: SimilarityProvider,
  send: SendPush = sendExpo,
  now = new Date(),
) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  const minutes = Number(part("hour")) * 60 + Number(part("minute"));
  const users = db
    .prepare(
      "SELECT user_id,hour,minute FROM notification_settings WHERE enabled=1",
    )
    .all();
  for (const user of users) {
    const scheduled = Number(user.hour) * 60 + Number(user.minute);
    if (minutes < scheduled || minutes >= scheduled + 15) continue;
    const devices = db
      .prepare(
        `SELECT d.push_token FROM devices d JOIN sessions s ON s.token_hash=d.session_hash
      WHERE d.user_id=? AND s.expires_at>?`,
      )
      .all(user.user_id, now.getTime());
    if (!devices.length) continue;
    const pending = devices.filter(
      (device) =>
        !db
          .prepare(
            "SELECT 1 FROM notification_deliveries WHERE user_id=? AND date=? AND push_token=?",
          )
          .get(user.user_id, date, device.push_token),
    );
    if (!pending.length) continue;
    const output = await getRecommendations(
      db,
      String(user.user_id),
      cafeteriaId,
      date,
      provider,
    );
    if (!output.ok || !output.data.recommendations.length) continue;
    for (const device of pending) {
      // 요청 중 로그아웃/계정변경/알림 해제가 일어나면 보내지 않는다.
      if (
        !db
          .prepare(
            `SELECT 1 FROM devices d JOIN sessions s ON s.token_hash=d.session_hash
        JOIN notification_settings n ON n.user_id=d.user_id
        WHERE d.push_token=? AND d.user_id=? AND n.enabled=1 AND s.expires_at>?`,
          )
          .get(device.push_token, user.user_id, Date.now())
      )
        continue;
      const claimed = db
        .prepare(
          "INSERT OR IGNORE INTO notification_deliveries(user_id,date,push_token,state) VALUES(?,?,?,'sending')",
        )
        .run(user.user_id, date, device.push_token);
      if (!claimed.changes) continue;
      try {
        const ticket = await send({
          to: String(device.push_token),
          title: "오늘의 학식 추천",
          body: `좋아하는 메뉴와 맞는 추천 ${output.data.recommendations.length}개가 있어요.${output.data.allergyAdvice.selected.length ? " 알레르기 유발 식품 포함 가능성은 식당에 확인해 주세요." : ""}`,
          data: { date },
          channelId: "meals",
        });
        db.prepare(
          "UPDATE notification_deliveries SET state=?,ticket_id=? WHERE user_id=? AND date=? AND push_token=?",
        ).run(
          ticket.status === "ok" ? "accepted" : "failed",
          ticket.id ?? null,
          user.user_id,
          date,
          device.push_token,
        );
        if (ticket.details?.error === "DeviceNotRegistered")
          db.prepare("DELETE FROM devices WHERE push_token=?").run(
            device.push_token,
          );
      } catch {
        // 전달 여부가 모호한 네트워크 오류는 중복 발송하지 않고 unknown으로 남긴다.
        db.prepare(
          "UPDATE notification_deliveries SET state='unknown' WHERE user_id=? AND date=? AND push_token=?",
        ).run(user.user_id, date, device.push_token);
      }
    }
  }
}
