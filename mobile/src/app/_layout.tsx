import { useEffect } from "react";
import { Stack, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SessionProvider } from "../lib/session";
import { observeNotifications } from "../lib/notifications";
export default function Layout() {
  useEffect(
    () =>
      observeNotifications((date) =>
        router.push({ pathname: "/", params: { date } }),
      ),
    [],
  );
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: "#F6F7F3" },
            headerTintColor: "#236B52",
          }}
        >
          <Stack.Screen name="index" options={{ title: "오늘의 학식" }} />
          <Stack.Screen
            name="preferences"
            options={{ title: "내 음식 취향" }}
          />
          <Stack.Screen name="settings" options={{ title: "계정과 알림" }} />
        </Stack>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
