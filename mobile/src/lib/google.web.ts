export async function googleToken(): Promise<string | null> {
  throw new Error(
    "구글 로그인은 Android/iOS 개발 빌드에서 사용할 수 있어요. 웹에서는 식단을 확인할 수 있어요.",
  );
}
export async function googleSignOut() {}
