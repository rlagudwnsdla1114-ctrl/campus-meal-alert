export async function registerNotifications(_token: string) {
  throw new Error("알림은 Android/iOS 개발 빌드에서 설정할 수 있어요.");
}
export function observeNotifications(_onDate: (date: string) => void) {
  return () => {};
}
