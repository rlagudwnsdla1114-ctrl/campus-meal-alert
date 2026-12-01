import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { initializeFoodCatalog } from "./food-catalog.ts";
import { initializeAllergens } from "./allergies.ts";

export function openDatabase(
  path = resolve("meal-data/local-data/campus-meal.db"),
) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  db.exec(
    readFileSync(
      new URL("../meal-data/db/schema.sql", import.meta.url),
      "utf8",
    ),
  );
  if (
    !db.prepare("SELECT version FROM schema_versions WHERE version=2").get()
  ) {
    db.exec(
      readFileSync(
        new URL("../meal-data/db/002_allergies.sql", import.meta.url),
        "utf8",
      ),
    );
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_state (
      cafeteria_id TEXT PRIMARY KEY REFERENCES cafeterias(id), source_url TEXT NOT NULL,
      checked_at TEXT, updated_at TEXT, content_hash TEXT, error TEXT
    );
    CREATE TABLE IF NOT EXISTS notification_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0, hour INTEGER NOT NULL DEFAULT 8,
      minute INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS devices (
      push_token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS notification_deliveries (
      user_id TEXT NOT NULL REFERENCES users(id), date TEXT NOT NULL, push_token TEXT NOT NULL,
      ticket_id TEXT, state TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id,date,push_token)
    );
  `);
  initializeFoodCatalog(db);
  initializeAllergens(db);
  return db;
}
