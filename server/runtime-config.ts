import { isAbsolute, join, relative, resolve } from "node:path";

export function runtimeConfig(
  env: NodeJS.ProcessEnv = process.env,
  argv: string[] = process.argv,
) {
  const production = env.NODE_ENV === "production";
  const demoMode = argv.includes("--demo");
  if (production && demoMode)
    throw new Error("운영 서버에서는 시연 계정을 사용할 수 없습니다.");
  const port = Number(env.PORT || 3100);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT는 1~65535 사이의 정수여야 합니다.");
  const clientIds = [
    ...new Set(
      [env.GOOGLE_CLIENT_IDS, env.GOOGLE_WEB_CLIENT_ID]
        .filter(Boolean)
        .join(",")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  if (
    production &&
    (!clientIds.length ||
      clientIds.some(
        (id) => !/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(id),
      ))
  )
    throw new Error(
      "실제 Google OAuth 웹 클라이언트 ID를 설정해야 운영 서버를 시작할 수 있습니다.",
    );

  const publicUrl =
    env.PUBLIC_URL?.trim() ||
    (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : "");
  const origin = (value: string) => {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      (production && url.protocol !== "https:")
    )
      throw new Error(
        "운영 주소에는 경로 없는 HTTPS 사이트 주소를 설정하세요.",
      );
    return url.origin;
  };
  const allowedOrigins = [
    ...new Set([
      ...(publicUrl ? [origin(publicUrl)] : []),
      ...(env.ALLOWED_ORIGINS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map(origin),
    ]),
  ];
  if (production && !allowedOrigins.length)
    throw new Error("PUBLIC_URL에 실제 HTTPS 사이트 주소를 설정하세요.");
  if (!allowedOrigins.length)
    allowedOrigins.push(`http://localhost:${port}`, `http://127.0.0.1:${port}`);

  const volumePath = env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
  const dbPath = demoMode
    ? ".runtime/demo.db"
    : env.DB_PATH?.trim() ||
      (volumePath ? join(volumePath, "campus-meal.db") : undefined);
  if (production) {
    if (!dbPath || !isAbsolute(dbPath))
      throw new Error(
        "DB_PATH에는 영구 저장 공간 안의 절대 경로를 설정하세요.",
      );
    if (env.RAILWAY_ENVIRONMENT_ID && !volumePath)
      throw new Error(
        "Railway Volume을 연결해야 회원 데이터를 유지할 수 있습니다.",
      );
    if (volumePath) {
      const inside = relative(resolve(volumePath), resolve(dbPath));
      if (
        !inside ||
        inside === ".." ||
        inside.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) ||
        isAbsolute(inside)
      )
        throw new Error(
          "DB_PATH는 연결한 Railway Volume 내부에 있어야 합니다.",
        );
    }
  }
  return {
    demoMode,
    port,
    host: demoMode
      ? "127.0.0.1"
      : env.HOST || (production ? "0.0.0.0" : "127.0.0.1"),
    dbPath,
    clientIds,
    googleClientId: env.GOOGLE_WEB_CLIENT_ID?.trim() || clientIds[0],
    allowedOrigins,
    secureCookies: production || env.SECURE_COOKIES === "true",
    publicUrl: publicUrl ? origin(publicUrl) : `http://localhost:${port}`,
  };
}
