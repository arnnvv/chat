import {
  SESSION_MAX_AGE_SECONDS,
  SESSION_REFRESH_THRESHOLD_SECONDS,
} from "./constants";
import { db } from "./db";
import { type Session, toUser, type User, type UserRow } from "./db/rows";
import { encodeBase32LowerCaseNoPadding, encodeHexLowerCase } from "./encoding";
import { sha256 } from "./sha";

export type SessionValidationResult =
  | { session: Session; user: User }
  | { session: null; user: null };

export function generateSessionToken() {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  const token = encodeBase32LowerCaseNoPadding(bytes);
  return token;
}

export async function createSession(
  token: string,
  userId: number,
): Promise<Session> {
  const sessionId = encodeHexLowerCase(sha256(new TextEncoder().encode(token)));
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);

  const session: Session = {
    id: sessionId,
    userId,
    expiresAt: expiresAt,
  };
  await db`
    INSERT INTO chat_sessions (id, user_id, expires_at)
    VALUES (${session.id}, ${session.userId}, ${session.expiresAt})
  `;
  return session;
}

export async function validateSessionToken(
  token: string,
): Promise<SessionValidationResult> {
  const sessionId = encodeHexLowerCase(sha256(new TextEncoder().encode(token)));
  const result = await db<UserRow & { session_expires_at: Date }>`
    SELECT u.*, s.expires_at AS session_expires_at
    FROM chat_sessions s
    JOIN chat_users u ON u.id = s.user_id
    WHERE s.id = ${sessionId}
  `;
  if (result.length < 1) {
    return {
      session: null,
      user: null,
    };
  }
  const user = toUser(result[0]);
  const session: Session = {
    id: sessionId,
    userId: user.id,
    expiresAt: result[0].session_expires_at,
  };
  if (Date.now() >= session.expiresAt.getTime()) {
    await db`DELETE FROM chat_sessions WHERE id = ${session.id}`;
    return {
      session: null,
      user: null,
    };
  }
  if (
    Date.now() >=
    session.expiresAt.getTime() - SESSION_REFRESH_THRESHOLD_SECONDS * 1000
  ) {
    session.expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
    await db`
      UPDATE chat_sessions SET expires_at = ${session.expiresAt} WHERE id = ${session.id}
    `;
  }
  return {
    session,
    user,
  };
}

export async function invalidateSession(sessionId: string) {
  await db`DELETE FROM chat_sessions WHERE id = ${sessionId}`;
}
