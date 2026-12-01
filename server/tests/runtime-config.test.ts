import test from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { runtimeConfig } from "../runtime-config.ts";

const volume = resolve(".runtime/test-volume");
const production = {
  NODE_ENV: "production",
  GOOGLE_WEB_CLIENT_ID: "123456-test.apps.googleusercontent.com",
  RAILWAY_ENVIRONMENT_ID: "test-environment",
  RAILWAY_PUBLIC_DOMAIN: "campus-test.up.railway.app",
  RAILWAY_VOLUME_MOUNT_PATH: volume,
};

test("공용 서버는 HTTPS·Google 로그인·영구 볼륨을 사용하고 시연 계정을 차단한다", () => {
  const config = runtimeConfig(production, []);
  assert.equal(config.demoMode, false);
  assert.equal(config.secureCookies, true);
  assert.equal(config.host, "0.0.0.0");
  assert.equal(config.dbPath, join(volume, "campus-meal.db"));
  assert.deepEqual(config.allowedOrigins, [
    "https://campus-test.up.railway.app",
  ]);
  assert.throws(() => runtimeConfig(production, ["--demo"]), /시연 계정/);
  assert.equal(
    runtimeConfig({ ...production, SECURE_COOKIES: "false" }, []).secureCookies,
    true,
  );
});

test("운영 설정 누락이나 임시 DB 경로를 정상 배포로 처리하지 않는다", () => {
  assert.throws(
    () => runtimeConfig({ ...production, GOOGLE_WEB_CLIENT_ID: "" }, []),
    /Google/,
  );
  assert.throws(
    () =>
      runtimeConfig({ ...production, GOOGLE_WEB_CLIENT_ID: "placeholder" }, []),
    /Google/,
  );
  assert.throws(
    () => runtimeConfig({ ...production, RAILWAY_PUBLIC_DOMAIN: "" }, []),
    /HTTPS/,
  );
  assert.throws(
    () =>
      runtimeConfig(
        {
          ...production,
          RAILWAY_VOLUME_MOUNT_PATH: "",
          DB_PATH: resolve("ephemeral.db"),
        },
        [],
      ),
    /Volume/,
  );
  for (const dbPath of [
    ":memory:",
    "local.db",
    resolve(".runtime/test-volume-other/data.db"),
    volume,
  ])
    assert.throws(
      () => runtimeConfig({ ...production, DB_PATH: dbPath }, []),
      /DB_PATH/,
    );
});

test("공개 주소는 정확한 HTTPS 원본만 허용한다", () => {
  for (const url of [
    "http://example.com",
    "https://example.com/path",
    "https://user:pass@example.com",
    "https://example.com?key=value",
    "https://example.com/#fragment",
  ])
    assert.throws(
      () => runtimeConfig({ ...production, PUBLIC_URL: url }, []),
      /HTTPS/,
    );
  assert.deepEqual(
    runtimeConfig(
      {
        ...production,
        PUBLIC_URL: "https://meal.example.com/",
        ALLOWED_ORIGINS: "https://meal.example.com",
      },
      [],
    ).allowedOrigins,
    ["https://meal.example.com"],
  );
});

test("로컬 개발과 기존 시연 DB 설정은 유지한다", () => {
  const config = runtimeConfig({}, ["--demo"]);
  assert.equal(config.dbPath, ".runtime/demo.db");
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.secureCookies, false);
  assert.deepEqual(config.allowedOrigins, [
    "http://localhost:3100",
    "http://127.0.0.1:3100",
  ]);
  assert.equal(runtimeConfig({ DB_PATH: "" }, []).dbPath, undefined);
  assert.throws(() => runtimeConfig({ PORT: "wrong" }, []), /PORT/);
});
