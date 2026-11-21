import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { api } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});
export async function registerNotifications(token: string) {
  if (Platform.OS === "web")
    throw new Error("알림은 Android/iOS 개발 빌드에서 설정할 수 있어요.");
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync("meals", {
      name: "학식 추천",
      importance: AndroidImportance.DEFAULT,
    });
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted)
    permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted)
    throw new Error("기기 설정에서 알림을 허용해 주세요.");
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId)
    throw new Error("개발 빌드의 Expo 프로젝트 ID 설정이 필요해요.");
  const pushToken = await Notifications.getExpoPushTokenAsync({ projectId });
  await api("/devices", token, {
    method: "PUT",
    body: { pushToken: pushToken.data },
  });
}
export function observeNotifications(onDate: (date: string) => void) {
  function handle(response: Notifications.NotificationResponse) {
    const date = response.notification.request.content.data?.date;
    if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date))
      onDate(date);
  }
  void Notifications.getLastNotificationResponseAsync().then((response) => {
    if (response) handle(response);
  });
  const subscription =
    Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
