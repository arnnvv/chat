import { randomBytes } from "node:crypto";

import { encodeBase32UpperCaseNoPadding } from "@chat/core/encoding";
import { type Context, Hono } from "hono";

import type { Services } from "@/context";
import type { UserRow } from "@/db/rows";
import {
  body,
  clientIp,
  type Env,
  email,
  endSession,
  fail,
  limit,
  randomToken,
  requireUser,
  sha256Hex,
  startSession,
  text,
} from "@/http";
import { hashPassword, verifyNothing, verifyPassword } from "@/password";

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;

type Purpose = "verify" | "reset";

const normalizeCode = (code: string) => code.trim().toUpperCase();

async function sendCode(services: Services, user: UserRow, purpose: Purpose) {
  await limit(services, `mail:${user.id}`, 5, 3600);
  const code = encodeBase32UpperCaseNoPadding(new Uint8Array(randomBytes(5)));
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await services.db.transaction(async (sql) => {
    await sql`
      DELETE FROM chat_email_verification_request
      WHERE user_id = ${user.id} AND purpose = ${purpose}
    `;
    await sql`
      INSERT INTO chat_email_verification_request (user_id, email, purpose, code, expires_at)
      VALUES (${user.id}, ${user.email}, ${purpose}, ${sha256Hex(code)}, ${expiresAt})
    `;
  });
  await services.sendMail(user.email, "Your OTP", `Your OTP is ${code}`);
}

async function consumeCode(services: Services, userId: number, purpose: Purpose, code: string) {
  // Counts the attempt before looking at the code, so parallel guesses can't
  // share one attempt.
  const [request] = await services.db<{ id: number; attempts: number; code: string }>`
    UPDATE chat_email_verification_request
    SET attempts = attempts + 1
    WHERE user_id = ${userId} AND purpose = ${purpose} AND expires_at > ${new Date()}
    RETURNING id, attempts, code
  `;
  if (
    !request ||
    request.attempts > MAX_CODE_ATTEMPTS ||
    request.code !== sha256Hex(normalizeCode(code))
  ) {
    return false;
  }
  const deleted = await services.db`
    DELETE FROM chat_email_verification_request WHERE id = ${request.id} RETURNING id
  `;
  return deleted.length === 1;
}

async function findByEmail(services: Services, address: string) {
  const [user] = await services.db<UserRow>`
    SELECT * FROM chat_users WHERE lower(email) = ${address}
  `;
  return user as UserRow | undefined;
}

async function newPassword(services: Services, value: unknown) {
  const password = text(value, "Password");
  if (password.length < 8) {
    fail(400, "Weak Password");
  }
  // Best effort: an outage at the breach list must not block signing up.
  if (await services.isPasswordBreached(password).catch(() => false)) {
    fail(400, "Weak Password");
  }
  return hashPassword(password);
}

function username(value: unknown) {
  const name = text(value, "Username");
  if (/\s/.test(name)) {
    fail(400, "Username should not contain spaces.");
  }
  if (/^(google|github)-/i.test(name)) {
    fail(400, "Username cannot start with 'google-' or 'github-'.");
  }
  return name;
}

/** Postgres error 23505. */
const isUniqueViolation = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === "23505";

const byIp = async (c: Context<Env>, action: string, max: number) =>
  limit(c.get("services"), `${action}:${clientIp(c)}`, max, 600);

export const auth = new Hono<Env>();

auth.post("/auth/login", async (c) => {
  const services = c.get("services");
  const input = await body(c);
  const address = email(input.email);
  const password = text(input.password, "Password");
  await byIp(c, "login", 30);
  await limit(services, `login:${sha256Hex(address)}`, 10, 600);

  const user = await findByEmail(services, address);
  if (!user) {
    await verifyNothing(password);
    fail(400, "Invalid email or password");
  }
  if (!user.password_hash) {
    fail(
      400,
      "This account was created using a social login. Please sign in with Google or GitHub.",
    );
  }
  if (!(await verifyPassword(user.password_hash, password))) {
    fail(400, "Invalid email or password");
  }
  await startSession(c, user.id);
  return c.json({ message: "Login successful" });
});

auth.post("/auth/signup", async (c) => {
  const services = c.get("services");
  const input = await body(c);
  const address = email(input.email);
  const name = username(input.username);
  await byIp(c, "signup", 10);
  if (await findByEmail(services, address)) {
    fail(409, "Email is already in use");
  }
  const password_hash = await newPassword(services, input.password);

  const [existingName] = await services.db`SELECT id FROM chat_users WHERE username = ${name}`;
  if (existingName) {
    fail(409, "Username is already taken");
  }
  let user: UserRow;
  try {
    [user] = await services.db<UserRow>`
      INSERT INTO chat_users (username, email, password_hash)
      VALUES (${name}, ${address}, ${password_hash})
      RETURNING *
    `;
  } catch (error) {
    // Someone else took one of them in the meantime.
    if (isUniqueViolation(error)) {
      fail(409, "Username is already taken");
    }
    throw error;
  }
  await startSession(c, user.id);
  // The account exists either way, and the code can be sent again.
  await sendCode(services, user, "verify").catch((error) =>
    console.error("Verification email:", error),
  );
  return c.json({ message: "Sign up successful" });
});

auth.post("/auth/logout", async (c) => {
  await endSession(c);
  return c.json({ message: "LoggingOut" });
});

auth.post("/auth/verify", requireUser, async (c) => {
  const services = c.get("services");
  const user = c.get("user");
  const code = text((await body(c)).code, "Code", 20);
  await limit(services, `code:${user.id}`, 20, 600);
  if (!(await consumeCode(services, user.id, "verify", code))) {
    fail(400, "Invalid or expired verification code");
  }
  await services.db`UPDATE chat_users SET verified = true WHERE id = ${user.id}`;
  return c.json({ message: "Email verified successfully" });
});

auth.post("/auth/verify/resend", requireUser, async (c) => {
  await sendCode(c.get("services"), c.get("user"), "verify");
  return c.json({ message: "New OTP has been sent to your email." });
});

for (const [path, message] of [
  ["forgot", "OTP Sent"],
  ["resend", "New OTP has been sent to your email."],
]) {
  auth.post(`/auth/password/${path}`, async (c) => {
    const services = c.get("services");
    const address = email((await body(c)).email);
    await byIp(c, "forgot", 10);
    const user = await findByEmail(services, address);
    if (!user) {
      fail(404, "User not found");
    }
    await sendCode(services, user, "reset");
    return c.json({ message });
  });
}

auth.post("/auth/password/verify", async (c) => {
  const services = c.get("services");
  const input = await body(c);
  const address = email(input.email);
  const code = text(input.code, "Code", 20);
  await byIp(c, "reset-code", 20);
  const user = await findByEmail(services, address);
  if (!user || !(await consumeCode(services, user.id, "reset", code))) {
    fail(400, "Invalid or expired verification code");
  }
  const token = randomToken();
  await services.db`
    INSERT INTO chat_password_reset_tokens (id, user_id, expires_at)
    VALUES (${sha256Hex(token)}, ${user.id}, ${new Date(Date.now() + CODE_TTL_MS)})
  `;
  return c.json({ token, message: "Email verified successfully" });
});

auth.post("/auth/password/reset", async (c) => {
  const services = c.get("services");
  const input = await body(c);
  const token = text(input.token, "Reset token");
  await byIp(c, "reset", 10);
  // Checked before spending the token, so a weak choice can be corrected.
  const password_hash = await newPassword(services, input.password);

  await services.db.transaction(async (sql) => {
    const [reset] = await sql<{ user_id: number }>`
      DELETE FROM chat_password_reset_tokens
      WHERE id = ${sha256Hex(token)} AND expires_at > ${new Date()}
      RETURNING user_id
    `;
    if (!reset) {
      fail(400, "This reset has expired. Please start again.");
    }
    const { user_id } = reset;
    // Only the mailbox owner gets here. If the account wasn't verified, they
    // didn't make its devices.
    await sql`
      DELETE FROM chat_devices d
      USING chat_users u
      WHERE d.user_id = ${user_id} AND u.id = d.user_id AND NOT u.verified
    `;
    await sql`
      UPDATE chat_users SET password_hash = ${password_hash}, verified = true WHERE id = ${user_id}
    `;
    await sql`DELETE FROM chat_sessions WHERE user_id = ${user_id}`;
    await sql`DELETE FROM chat_password_reset_tokens WHERE user_id = ${user_id}`;
  });
  return c.json({ message: "Password successfully reset" });
});

auth.get("/me", requireUser, (c) => {
  const user = c.get("user");
  return c.json({
    id: user.id,
    username: user.username,
    email: user.email,
    verified: user.verified,
    picture: user.picture,
  });
});

auth.post("/me/username", requireUser, async (c) => {
  const services = c.get("services");
  const user = c.get("user");
  const name = username((await body(c)).username);
  await limit(services, `username:${user.id}`, 10, 3600);
  try {
    await services.db`UPDATE chat_users SET username = ${name} WHERE id = ${user.id}`;
  } catch (error) {
    if (isUniqueViolation(error)) {
      fail(409, "Username already taken");
    }
    throw error;
  }
  return c.json({ message: "Username set" });
});

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Decided by content: the name and type a browser sends prove nothing. */
function imageType(bytes: Uint8Array) {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") {
    return "png";
  }
  if (/^GIF8[79]a$/.test(ascii(0, 6))) {
    return "gif";
  }
  return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" ? "webp" : null;
}

auth.post("/me/picture", requireUser, async (c) => {
  const services = c.get("services");
  const user = c.get("user");
  await limit(services, `picture:${user.id}`, 10, 3600);
  const file = (await c.req.parseBody()).file;
  if (!(file instanceof File) || file.size > MAX_IMAGE_BYTES) {
    fail(400, "Pick an image of up to 2 MB.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = imageType(bytes);
  if (!type) {
    fail(400, "Use a JPEG, PNG, GIF or WebP image.");
  }
  const picture = await services.uploadImage(
    new File([bytes], `avatar.${type}`, { type: `image/${type}` }),
  );
  await services.db`UPDATE chat_users SET picture = ${picture} WHERE id = ${user.id}`;
  return c.json({ message: "Picture updated." });
});
