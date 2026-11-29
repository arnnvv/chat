import { createHash, randomBytes } from "node:crypto";

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";

import type { Services } from "@/context";
import type { UserRow } from "@/db/rows";

export type Env = { Variables: { services: Services; user: UserRow } };
export type Ctx = Context<Env>;

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

export function fail(
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502,
  message: string,
): never {
  throw new HTTPException(status, { message });
}

export const sha256Hex = (value: string) => createHash("sha256").update(value).digest("hex");

export const randomToken = () => randomBytes(32).toString("base64url");

export async function body(c: Ctx): Promise<Record<string, unknown>> {
  const value: unknown = await c.req.json().catch(() => null);
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : fail(400, "Invalid request.");
}

export function text(value: unknown, label: string, max = 255) {
  return typeof value === "string" && value.length > 0 && value.length <= max
    ? value
    : fail(400, `${label} is required`);
}

export function email(value: unknown) {
  const address = text(value, "Email").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? address : fail(400, "Invalid email");
}

export function id(value: unknown) {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" &&
    Number.isInteger(parsed) &&
    parsed > 0 &&
    parsed <= 0x7fffffff
    ? parsed
    : fail(400, "Invalid id.");
}

/** Fixed-window limit in the database, so it holds across instances. */
export async function limit(services: Services, key: string, max: number, seconds: number) {
  const [row] = await services.db<{ count: number }>`
    INSERT INTO chat_rate_limits AS used (key, count, reset_at)
    VALUES (${key}, 1, now() + make_interval(secs => ${seconds}))
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN used.reset_at <= now() THEN 1 ELSE used.count + 1 END,
      reset_at = CASE WHEN used.reset_at <= now() THEN excluded.reset_at ELSE used.reset_at END
    RETURNING count
  `;
  if (!row || row.count > max) {
    fail(429, "Too many requests");
  }
}

/** Vercel sets this header itself, replacing whatever the client sent. */
export const clientIp = (c: Ctx) => c.req.header("x-real-ip") ?? "local";

// The __Host- prefix stops any other subdomain from setting this cookie.
const cookieName = (c: Ctx) => (c.get("services").config.secure ? "__Host-session" : "session");

export const cookieOptions = (c: Ctx) =>
  ({
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: c.get("services").config.secure,
  }) as const;

export async function startSession(c: Ctx, userId: number) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_MS);
  const { db } = c.get("services");
  await db`
    INSERT INTO chat_sessions (id, user_id, expires_at)
    VALUES (${sha256Hex(token)}, ${userId}, ${expiresAt})
  `;
  setCookie(c, cookieName(c), token, {
    ...cookieOptions(c),
    expires: expiresAt,
  });
}

export async function endSession(c: Ctx) {
  const token = getCookie(c, cookieName(c));
  if (token) {
    const { db } = c.get("services");
    await db`DELETE FROM chat_sessions WHERE id = ${sha256Hex(token)}`;
  }
  deleteCookie(c, cookieName(c), cookieOptions(c));
}

export async function currentUser(c: Ctx): Promise<UserRow | null> {
  const token = getCookie(c, cookieName(c));
  if (!token) {
    return null;
  }
  const { db } = c.get("services");
  const sessionId = sha256Hex(token);
  const [row] = await db<UserRow & { expires_at: Date }>`
    SELECT u.*, s.expires_at
    FROM chat_sessions s
    JOIN chat_users u ON u.id = s.user_id
    WHERE s.id = ${sessionId}
  `;
  if (!row) {
    return null;
  }

  const { expires_at, ...user } = row;
  const remaining = expires_at.getTime() - Date.now();
  if (remaining <= 0) {
    await db`DELETE FROM chat_sessions WHERE id = ${sessionId}`;
    return null;
  }
  if (remaining < SESSION_MS / 2) {
    const expiresAt = new Date(Date.now() + SESSION_MS);
    await db`UPDATE chat_sessions SET expires_at = ${expiresAt} WHERE id = ${sessionId}`;
    setCookie(c, cookieName(c), token, {
      ...cookieOptions(c),
      expires: expiresAt,
    });
  }
  return user;
}

export async function requireUser(c: Ctx, next: () => Promise<void>) {
  const user = await currentUser(c);
  c.set("user", user ?? fail(401, "Not logged in."));
  await next();
}

export async function requireVerified(c: Ctx, next: () => Promise<void>) {
  const user = await currentUser(c);
  if (!user) {
    fail(401, "Not logged in.");
  }
  if (!user.verified) {
    fail(403, "Verify your email first.");
  }
  c.set("user", user);
  await next();
}
