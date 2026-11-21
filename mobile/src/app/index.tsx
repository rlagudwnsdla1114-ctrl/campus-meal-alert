import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View, Linking, AppState } from "react-native";
import { router, useLocalSearchParams, useFocusEffect } from "expo-router";
import {
  api,
  mealNames,
  mealTypes,
  today,
  shiftDate,
  type Meal,
  type DailyMeals,
  type Recommendations,
  type SyncStatus,
} from "../lib/api";
import { useSession } from "../lib/session";
import { Screen, Card, Button, styles } from "../components/ui";
const statusText = {
  closed: "휴무",
  unknown: "운영 정보를 확인 중이에요.",
  not_registered: "등록된 식단이 없어요.",
};
export default function Home() {
  const session = useSession();
  const params = useLocalSearchParams<{ date?: string }>();
  const date =
    params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)
      ? params.date
      : today();
  const setDate = (value: string) => router.setParams({ date: value });
  const [selected, setSelected] = useState<Meal | "all">("all");
  const [meals, setMeals] = useState<DailyMeals | null>(null);
  const [recommendations, setRecommendations] =
    useState<Recommendations | null>(null);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [error, setError] = useState("");
  const [recError, setRecError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError("");
    setRecError("");
    setMeals(null);
    setRecommendations(null);
    const [mealResult, syncResult, recResult] = await Promise.allSettled([
      api<DailyMeals>(`/meals?date=${date}`),
      api<SyncStatus>("/sync"),
      session.token
        ? api<Recommendations>(`/recommendations?date=${date}`, session.token)
        : Promise.resolve(null),
    ]);
    if (id !== request.current) return;
    if (mealResult.status === "fulfilled") setMeals(mealResult.value);
    else setError(mealResult.reason.message);
    if (syncResult.status === "fulfilled") setSync(syncResult.value);
    if (recResult.status === "fulfilled") setRecommendations(recResult.value);
    else setRecError(recResult.reason.message);
    setLoading(false);
  }, [date, session.token]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return () => {
        request.current++;
      };
    }, [refresh]),
  );
  useEffect(() => {
    const timer = setInterval(() => {
      void refresh();
    }, 60000);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") void refresh();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [refresh]);
  return (
    <Screen>
      <Text style={styles.muted}>충남도립대학교 학생식당</Text>
      <Text style={styles.title}>오늘은 뭐 먹지?</Text>
      <View style={styles.row}>
        <Button
          label="내 취향"
          secondary
          onPress={() => router.push("/preferences")}
        />
        <Button
          label="계정·알림"
          secondary
          onPress={() => router.push("/settings")}
        />
      </View>
      <View style={styles.row}>
        <Button
          label="이전 날"
          secondary
          onPress={() => setDate(shiftDate(date, -1))}
        />
        <Text style={styles.heading}>{date}</Text>
        <Button
          label="다음 날"
          secondary
          onPress={() => setDate(shiftDate(date, 1))}
        />
        <Button label="오늘" secondary onPress={() => setDate(today())} />
      </View>
      <View style={styles.row}>
        {(["all", ...mealTypes] as const).map((type) => (
          <Button
            key={type}
            label={type === "all" ? "전체" : mealNames[type]}
            secondary={selected !== type}
            onPress={() => setSelected(type)}
          />
        ))}
      </View>
      <Button
        label="새로고침"
        disabled={loading}
        onPress={() => void refresh()}
      />
      {loading && <ActivityIndicator color="#236B52" />}
      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      {meals &&
        mealTypes
          .filter((type) => selected === "all" || type === selected)
          .map((type) => (
            <Card key={type}>
              <Text style={styles.heading}>{mealNames[type]}</Text>
              {meals.mealStatus[type] === "available" ? (
                meals.meals[type].map((food, i) => (
                  <Text key={`${food}-${i}`} style={styles.text}>
                    {food}
                  </Text>
                ))
              ) : (
                <Text style={styles.muted}>
                  {
                    statusText[
                      meals.mealStatus[type] as keyof typeof statusText
                    ]
                  }
                </Text>
              )}
            </Card>
          ))}
      <Text style={styles.heading}>나를 위한 추천</Text>
      {!session.user ? (
        <Card>
          <Text style={styles.text}>
            구글 로그인하고 좋아하는 음식을 등록해 보세요.
          </Text>
          <Button
            label={session.busy ? "로그인 중…" : "Google로 계속하기"}
            disabled={!session.ready || session.busy}
            onPress={() => void session.signIn()}
          />
          {!!session.error && <Text style={styles.error}>{session.error}</Text>}
        </Card>
      ) : (
        <>
          {!!recError && <Text style={styles.error}>{recError}</Text>}
          {recommendations?.status === "fallback" && (
            <Text style={styles.muted}>
              AI 추천을 사용할 수 없어 음식 이름이 일치하는 기본 추천을
              표시해요.
            </Text>
          )}
          {recommendations &&
            recommendations.recommendations.filter(
              (r) => selected === "all" || r.meal === selected,
            ).length === 0 && (
              <Card>
                <Text style={styles.text}>
                  선택한 끼니에 맞는 추천이 없어요.
                </Text>
                <Button
                  label="선호 음식 등록하기"
                  secondary
                  onPress={() => router.push("/preferences")}
                />
              </Card>
            )}
          {recommendations?.recommendations
            .filter((r) => selected === "all" || r.meal === selected)
            .map((item) => (
              <Card key={`${item.meal}-${item.foodId}`}>
                <Text style={styles.muted}>
                  {mealNames[item.meal]} ·{" "}
                  {item.type === "similar" ? "AI 유사 추천" : "선호 음식 일치"}
                </Text>
                <Text style={styles.heading}>{item.menu}</Text>
                <Text style={styles.text}>{item.reason}</Text>
                <Text style={styles.muted}>
                  좋아하는 음식: {item.matchedFood}
                </Text>
                <Button
                  label="이 메뉴 싫어요"
                  secondary
                  onPress={() =>
                    router.push({
                      pathname: "/preferences",
                      params: { foodId: item.foodId, foodName: item.menu },
                    })
                  }
                />
              </Card>
            ))}
        </>
      )}
      <Card>
        <Text style={styles.muted}>
          학교 공식 식단을 자동으로 확인해요. 학교에서 변경하면 다음 수집 때
          반영돼요.
        </Text>
        <Text style={styles.muted}>
          마지막 확인:{" "}
          {sync?.checked_at
            ? new Date(sync.checked_at).toLocaleString("ko-KR", {
                timeZone: "Asia/Seoul",
              })
            : "아직 수집 전"}
        </Text>
        {!!sync?.error && <Text style={styles.error}>{sync.error}</Text>}
        {sync?.lastDate && (
          <Text style={styles.muted}>
            등록된 기간: {sync.firstDate} ~ {sync.lastDate}
          </Text>
        )}
        <Button
          label="학교 원본 식단 보기"
          secondary
          onPress={() =>
            void Linking.openURL(
              "https://www.cnsu.ac.kr/univ/unilife/facilities/menu.do",
            )
          }
        />
      </Card>
    </Screen>
  );
}
