import { Platform } from "react-native";

export async function googleToken(): Promise<string | null> {
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!clientId) throw new Error("구글 로그인 클라이언트 ID 설정이 필요해요.");
  const { GoogleSignin, isSuccessResponse } =
    await import("@react-native-google-signin/google-signin");
  GoogleSignin.configure({
    webClientId: clientId,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  });
  if (Platform.OS === "android")
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const response = await GoogleSignin.signIn();
  if (!isSuccessResponse(response)) return null;
  if (!response.data.idToken)
    throw new Error("구글 로그인 토큰을 받지 못했어요.");
  return response.data.idToken;
}
export async function googleSignOut() {
  const { GoogleSignin } =
    await import("@react-native-google-signin/google-signin");
  await GoogleSignin.signOut();
}
