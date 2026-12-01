import { createHash, randomBytes, randomUUID } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import type { DatabaseSync } from "node:sqlite";

export interface GoogleIdentity {
  sub: string;
  name?: string;
}
export type VerifyGoogle = (idToken: string) => Promise<GoogleIdentity>;
export const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export function googleVerifier(clientIds: string[]): VerifyGoogle {
  const client = new OAuth2Client();
  return async (token) => {
    if (!clientIds.length) throw new Error("Google login is not configured");
    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: clientIds,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub) throw new Error("Invalid Google identity");
    return { sub: payload.sub, name: payload.name };
  };
}

export function createSession(
  db: DatabaseSync,
  identity: GoogleIdentity,
  provider: "google" | "local" = "google",
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  db.exec("BEGIN IMMEDIATE");
  try {
    const account = db
      .prepare(
        "SELECT user_id FROM auth_accounts WHERE provider=? AND provider_subject=?",
      )
      .get(provider, identity.sub);
    const userId = account ? String(account.user_id) : randomUUID();
    if (!account) {
      db.prepare("INSERT INTO users(id,nickname) VALUES(?,?)").run(
        userId,
        identity.name?.trim().slice(0, 100) || "학식 친구",
      );
      db.prepare(
        "INSERT INTO auth_accounts(id,user_id,provider,provider_subject) VALUES(?,?,?,?)",
      ).run(randomUUID(), userId, provider, identity.sub);
    }
    db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(Date.now());
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      tokenHash(token),
      userId,
      expiresAt,
    );
    const user = db
      .prepare("SELECT id,nickname FROM users WHERE id=?")
      .get(userId)!;
    db.exec("COMMIT");
    return { token, expiresAt, user };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function authenticatedUser(db: DatabaseSync, authorization?: string) {
  if (!authorization?.startsWith("Bearer ")) return undefined;
  const row = db
    .prepare(
      `SELECT u.id,u.nickname FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>?`,
    )
    .get(tokenHash(authorization.slice(7)), Date.now());
  return row
    ? { id: String(row.id), nickname: String(row.nickname) }
    : undefined;
}
