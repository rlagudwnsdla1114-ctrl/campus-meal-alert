import { useCallback, useEffect, useState } from "react";
import { Text, TextInput, View, ActivityIndicator } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { api, type Food, type Preference } from "../lib/api";
import { useSession } from "../lib/session";
import { Button, Card, Screen, styles } from "../components/ui";

export default function Preferences() {
  const session = useSession();
  if (!session.token)
    return (
      <Screen>
        <Text style={styles.title}>내 음식 취향</Text>
        <Text style={styles.text}>로그인하면 내 취향을 저장할 수 있어요.</Text>
        <Button
          label="Google로 계속하기"
          disabled={!session.ready || session.busy}
          onPress={() => void session.signIn()}
        />
        {!!session.error && <Text style={styles.error}>{session.error}</Text>}
      </Screen>
    );
  return <Editor key={session.user?.id} token={session.token} />;
}
function Editor({ token }: { token: string }) {
  const params = useLocalSearchParams<{ foodId?: string; foodName?: string }>();
  const [preferences, setPreferences] = useState<Preference[]>([]);
  const [foods, setFoods] = useState<Food[]>([]);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Food | null>(
    params.foodId
      ? {
          id: params.foodId,
          name: params.foodName ?? "추천 메뉴",
          category: "unknown",
        }
      : null,
  );
  const [preference, setPreference] = useState<"liked" | "disliked">(
    params.foodId ? "disliked" : "liked",
  );
  const [reason, setReason] = useState("taste_texture");
  const [note, setNote] = useState("");
  const [allergens, setAllergens] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>([]);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const values = await api<Preference[]>("/preferences", token);
    setPreferences(values);
  }, [token]);
  useEffect(() => {
    const controller = new AbortController();
    void api<Preference[]>("/preferences", token, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setPreferences(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    void api<{ id: string; name: string }[]>("/allergens", token, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setAllergens(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [token]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api<Food[]>(`/foods?q=${encodeURIComponent(query)}`, token, {
        signal: controller.signal,
      })
        .then((data) => {
          if (!controller.signal.aborted) setFoods(data);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, token]);
  async function save() {
    if (!chosen || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (replacing)
        await api("/preferences/replace", token, {
          method: "PUT",
          body: { previousFoodId: replacing, foodId: chosen.id },
        });
      else
        await api("/preferences", token, {
          method: "PUT",
          body: {
            foodId: chosen.id,
            preference,
            reason,
            note,
            allergenIds: selectedAllergens,
          },
        });
      await load();
      setChosen(null);
      setReplacing(null);
      setNote("");
      setSelectedAllergens([]);
      setMessage("취향을 저장했어요. 다음 추천부터 반영돼요.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/preferences/${encodeURIComponent(id)}`, token, {
        method: "DELETE",
      });
      await load();
      setMessage("취향을 삭제했어요.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "삭제하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen>
      <Text style={styles.title}>좋아하는 맛을 알려줘</Text>
      <Text style={styles.muted}>
        학교 식단에 등록된 음식을 검색해 선택하세요.
      </Text>
      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      {!!message && <Text style={styles.muted}>{message}</Text>}
      <TextInput
        accessibilityLabel="음식 검색"
        placeholder="예: 돈까스, 김치"
        value={query}
        onChangeText={setQuery}
        style={styles.input}
      />
      <View style={styles.row}>
        {foods.map((food) => (
          <Button
            key={food.id}
            label={food.name}
            secondary={chosen?.id !== food.id}
            onPress={() => setChosen(food)}
          />
        ))}
      </View>
      {!foods.length && (
        <Text style={styles.muted}>
          검색된 음식이 없어요. 학교 식단 수집 상태나 검색어를 확인해 주세요.
        </Text>
      )}
      {chosen && (
        <Card>
          <Text style={styles.heading}>
            {replacing ? "선호 음식 변경: " : ""}
            {chosen.name}
          </Text>
          <View style={styles.row}>
            <Button
              label="좋아요"
              secondary={preference !== "liked"}
              onPress={() => setPreference("liked")}
            />
            {!replacing && (
              <Button
                label="싫어요"
                secondary={preference !== "disliked"}
                onPress={() => setPreference("disliked")}
              />
            )}
          </View>
          {preference === "disliked" && !replacing && (
            <>
              <View style={styles.row}>
                {[
                  { id: "taste_texture", name: "맛·식감" },
                  { id: "allergy", name: "알레르기" },
                  { id: "other", name: "기타" },
                ].map((item) => (
                  <Button
                    key={item.id}
                    label={item.name}
                    secondary={reason !== item.id}
                    onPress={() => setReason(item.id)}
                  />
                ))}
              </View>
              <TextInput
                accessibilityLabel="비선호 메모"
                placeholder="메모 (선택)"
                maxLength={500}
                value={note}
                onChangeText={setNote}
                style={styles.input}
              />
              {reason === "allergy" && (
                <>
                  <Text style={styles.error}>
                    알레르기 정보 저장용이에요. 현재 추천은 메뉴 성분 기반
                    안전성을 보장하지 않아요.
                  </Text>
                  <View style={styles.row}>
                    {allergens.map((item) => (
                      <Button
                        key={item.id}
                        label={item.name}
                        secondary={!selectedAllergens.includes(item.id)}
                        onPress={() =>
                          setSelectedAllergens((prev) =>
                            prev.includes(item.id)
                              ? prev.filter((id) => id !== item.id)
                              : [...prev, item.id],
                          )
                        }
                      />
                    ))}
                  </View>
                  {!allergens.length && (
                    <Text style={styles.muted}>
                      알레르기 성분 목록 준비가 필요해요.
                    </Text>
                  )}
                </>
              )}
            </>
          )}
          <Button
            label="저장"
            disabled={
              busy ||
              (preference === "disliked" &&
                reason === "allergy" &&
                !selectedAllergens.length &&
                !replacing)
            }
            onPress={() => void save()}
          />
          <Button
            label="취소"
            secondary
            onPress={() => {
              setChosen(null);
              setReplacing(null);
            }}
          />
        </Card>
      )}
      {busy && <ActivityIndicator />}
      {(["liked", "disliked"] as const).map((kind) => (
        <Card key={kind}>
          <Text style={styles.heading}>
            {kind === "liked" ? "좋아하는 음식" : "싫어하는 음식"}
          </Text>
          {preferences.filter((p) => p.preference === kind).length === 0 && (
            <Text style={styles.muted}>아직 등록하지 않았어요.</Text>
          )}
          {preferences
            .filter((p) => p.preference === kind)
            .map((p) => (
              <View key={p.food.id} style={{ gap: 8, marginVertical: 6 }}>
                <Text style={styles.text}>{p.food.name}</Text>
                {p.note && <Text style={styles.muted}>{p.note}</Text>}
                <View style={styles.row}>
                  {kind === "liked" && (
                    <Button
                      label="음식 변경"
                      secondary
                      disabled={busy}
                      onPress={() => {
                        setReplacing(p.food.id);
                        setChosen(p.food);
                        setPreference("liked");
                        setMessage("검색에서 새 음식을 선택한 뒤 저장하세요.");
                      }}
                    />
                  )}
                  <Button
                    label="삭제"
                    secondary
                    disabled={busy}
                    onPress={() => void remove(p.food.id)}
                  />
                </View>
              </View>
            ))}
        </Card>
      ))}
    </Screen>
  );
}
