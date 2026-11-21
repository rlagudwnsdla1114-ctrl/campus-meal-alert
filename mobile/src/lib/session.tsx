import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { api, ApiError, type User } from "./api";
import { googleToken, googleSignOut } from "./google";

const STORAGE_KEY = "campus-session";
async function readToken() {
  return Platform.OS === "web" ? null : SecureStore.getItemAsync(STORAGE_KEY);
}
async function writeToken(value: string | null) {
  if (Platform.OS === "web") return;
  if (value) await SecureStore.setItemAsync(STORAGE_KEY, value);
  else await SecureStore.deleteItemAsync(STORAGE_KEY);
}
interface Session {
  token: string | null;
  user: User | null;
  ready: boolean;
  busy: boolean;
  error: string;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}
const Context = createContext<Session | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await readToken();
        if (saved) {
          const current = await api<User>("/me", saved);
          if (active) {
            setToken(saved);
            setUser(current);
          }
        }
      } catch (e) {
        if (e instanceof ApiError && e.code === "UNAUTHENTICATED")
          await writeToken(null);
        if (active)
          setError(
            e instanceof Error ? e.message : "로그인 복원에 실패했어요.",
          );
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  async function signIn() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const idToken = await googleToken();
      if (!idToken) return;
      const session = await api<{ token: string; user: User }>(
        "/auth/google",
        null,
        { method: "POST", body: { idToken } },
      );
      await writeToken(session.token);
      setToken(session.token);
      setUser(session.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : "로그인에 실패했어요.");
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      // 서버 세션 폐기 성공 후 기기 세션을 제거한다. 네트워크 실패 시 재시도 가능.
      if (token) {
        try {
          await api("/auth/logout", token, { method: "POST" });
        } catch (error) {
          // 이미 만료된 세션도 기기에서 로그아웃할 수 있어야 한다.
          if (!(error instanceof ApiError) || error.code !== "UNAUTHENTICATED") throw error;
        }
      }
      await writeToken(null);
      setToken(null);
      setUser(null);
      await googleSignOut().catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "로그아웃에 실패했어요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Context.Provider
      value={{ token, user, ready, busy, error, signIn, signOut }}
    >
      {children}
    </Context.Provider>
  );
}
export function useSession() {
  const session = useContext(Context);
  if (!session) throw new Error("Session provider missing");
  return session;
}
