import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useSession } from "../lib/session";
import { api } from "../lib/api";
import { registerNotifications } from "../lib/notifications";
import { Screen, Card, Button, styles } from "../components/ui";
export default function Settings() {
  const session = useSession();
  return (
    <Screen>
      <Text style={styles.title}>계정과 알림</Text>
      <Card>
        <Text style={styles.text}>
          {session.user
            ? `${session.user.nickname}님`
            : "로그인하고 내 취향을 저장하세요."}
        </Text>
        <Button
          label={session.user ? "로그아웃" : "Google로 계속하기"}
          disabled={!session.ready || session.busy}
          onPress={() =>
            void (session.user ? session.signOut() : session.signIn())
          }
        />
        {!!session.error && <Text style={styles.error}>{session.error}</Text>}
      </Card>
      {session.token && (
        <NotificationSettings key={session.user?.id} token={session.token} />
      )}
    </Screen>
  );
}
function NotificationSettings({ token }: { token: string }) {
  const [enabled, setEnabled] = useState(false);
  const [hour, setHour] = useState("8");
  const [minute, setMinute] = useState("0");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void api<{ enabled: number; hour: number; minute: number }>(
      "/notifications",
      token,
    )
      .then((data) => {
        if (active) {
          setEnabled(!!data.enabled);
          setHour(String(data.hour));
          setMinute(String(data.minute));
        }
      })
      .catch((e) => {
        if (active) setMessage(e.message);
      });
    return () => {
      active = false;
    };
  }, [token]);
  async function save(next: boolean) {
    const h = Number(hour),
      m = Number(minute);
    if (
      !/^\d{1,2}$/.test(hour) ||
      !/^\d{1,2}$/.test(minute) ||
      h > 23 ||
      m > 59
    ) {
      setMessage("시간은 0~23, 분은 0~59로 입력하세요.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      if (next) await registerNotifications(token);
      await api("/notifications", token, {
        method: "PUT",
        body: { enabled: next, hour: h, minute: m },
      });
      setEnabled(next);
      setMessage(next ? "추천 알림을 설정했어요." : "추천 알림을 껐어요.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "설정하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <Text style={styles.heading}>추천 알림 {enabled ? "켜짐" : "꺼짐"}</Text>
      <Text style={styles.muted}>
        한국 시간 기준으로 오늘의 추천이 있을 때 알려드려요. 개발 중에는 서버가
        켜져 있어야 해요.
      </Text>
      <View style={styles.row}>
        <TextInput
          accessibilityLabel="알림 시"
          keyboardType="number-pad"
          maxLength={2}
          value={hour}
          onChangeText={setHour}
          style={[styles.input, { width: 80 }]}
        />
        <Text style={styles.text}>시</Text>
        <TextInput
          accessibilityLabel="알림 분"
          keyboardType="number-pad"
          maxLength={2}
          value={minute}
          onChangeText={setMinute}
          style={[styles.input, { width: 80 }]}
        />
        <Text style={styles.text}>분</Text>
      </View>
      <Button
        label="알림 켜기·시간 저장"
        disabled={busy}
        onPress={() => void save(true)}
      />
      <Button
        label="알림 끄기"
        secondary
        disabled={busy}
        onPress={() => void save(false)}
      />
      {!!message && <Text style={styles.muted}>{message}</Text>}
    </Card>
  );
}
