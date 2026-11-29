import { createHash, timingSafeEqual } from "node:crypto";

import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import type { Services } from "@/context";
import type { UserRow } from "@/db/rows";
import { validateIdToken } from "@/google-id-token";
import {
  type Ctx,
  clientIp,
  cookieOptions,
  currentUser,
  type Env,
  limit,
  randomToken,
  startSession,
} from "@/http";

interface Profile {
  id: string;
  email: string;
  name: string;
  picture: string | null;
}

type Provider = "google" | "github";

const ENDPOINTS = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid profile email",
  },
  github: {
    authorize: "https://github.com/login/oauth/authorize",
    token: "https://github.com/login/oauth/access_token",
    scope: "user:email",
  },
};

async function json(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`${new URL(url).hostname} answered ${response.status}.`);
  }
  return response.json();
}

async function googleProfile(idToken: string, clientId: string, nonce: string): Promise<Profile> {
  const claims = (await validateIdToken(idToken, clientId, nonce)) as Record<string, unknown>;
  if (
    claims.email_verified !== true ||
    typeof claims.email !== "string" ||
    typeof claims.sub !== "string"
  ) {
    throw new Error("Google has not verified this email.");
  }
  return {
    id: claims.sub,
    email: claims.email,
    name: typeof claims.name === "string" ? claims.name.split(" ")[0] : "user",
    picture: typeof claims.picture === "string" ? claims.picture : null,
  };
}

async function githubProfile(accessToken: string): Promise<Profile> {
  const init = {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "User-Agent": "secure-chat-app",
    },
  };
  const [user, emails] = (await Promise.all([
    json("https://api.github.com/user", init),
    json("https://api.github.com/user/emails", init),
  ])) as [
    { id: number; login: string; name: string | null; avatar_url: string },
    Array<{ email: string; primary: boolean; verified: boolean }>,
  ];
  const primary = emails.find((entry) => entry.primary && entry.verified);
  if (!primary || !Number.isInteger(user.id)) {
    throw new Error("GitHub has not verified this email.");
  }
  return {
    id: String(user.id),
    email: primary.email,
    name: user.name ?? user.login,
    picture: user.avatar_url,
  };
}

/** The provider has verified `profile.email` by the time this is called. */
export async function upsertOAuthUser(
  services: Services,
  provider: Provider,
  profile: Profile,
): Promise<UserRow> {
  const googleId = provider === "google" ? profile.id : null;
  const githubId = provider === "github" ? profile.id : null;

  return services.db.transaction(async (sql) => {
    // The other id is null, which equals nothing.
    const [known] = await sql<UserRow>`
      SELECT * FROM chat_users WHERE google_id = ${googleId} OR github_id = ${githubId}
    `;
    if (known) {
      if (known.picture === profile.picture) {
        return known;
      }
      const [updated] = await sql<UserRow>`
        UPDATE chat_users SET picture = ${profile.picture} WHERE id = ${known.id} RETURNING *
      `;
      return updated;
    }

    const email = profile.email.toLowerCase();
    const [existing] = await sql<UserRow>`
      SELECT * FROM chat_users WHERE lower(email) = ${email} FOR UPDATE
    `;
    if (existing) {
      if (!existing.verified) {
        // Whoever made this account never proved they own the email. Nothing
        // of theirs may survive into the real owner's account.
        await sql`DELETE FROM chat_sessions WHERE user_id = ${existing.id}`;
        await sql`DELETE FROM chat_devices WHERE user_id = ${existing.id}`;
      }
      const [linked] = await sql<UserRow>`
        UPDATE chat_users SET
          google_id = COALESCE(${googleId}, google_id),
          github_id = COALESCE(${githubId}, github_id),
          password_hash = CASE WHEN verified THEN password_hash END,
          verified = true,
          picture = ${profile.picture}
        WHERE id = ${existing.id}
        RETURNING *
      `;
      return linked;
    }

    const base = `${provider}-${profile.name}`;
    const [taken] = await sql`SELECT id FROM chat_users WHERE username = ${base}`;
    const username = taken ? `${base}-${randomToken().slice(0, 8)}` : base;
    const [created] = await sql<UserRow>`
      INSERT INTO chat_users (username, email, google_id, github_id, verified, picture)
      VALUES (${username}, ${email}, ${googleId}, ${githubId}, true, ${profile.picture})
      RETURNING *
    `;
    return created;
  });
}

function sameText(a: string, b: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

const cookie = (c: Ctx, provider: Provider) =>
  `${c.get("services").config.secure ? "__Host-" : ""}oauth-${provider}`;

export const oauth = new Hono<Env>();

for (const provider of ["google", "github"] as const) {
  const endpoints = ENDPOINTS[provider];
  const redirectUri = (c: Ctx) =>
    `${c.get("services").config.apiOrigin}/login/${provider}/callback`;

  oauth.get(`/login/${provider}`, async (c) => {
    const { config } = c.get("services");
    if (await currentUser(c)) {
      return c.redirect(`${config.appOrigin}/`);
    }
    const state = randomToken();
    const verifier = randomToken();
    const nonce = randomToken();
    setCookie(c, cookie(c, provider), [state, verifier, nonce].join("."), {
      ...cookieOptions(c),
      maxAge: 600,
    });

    const url = new URL(endpoints.authorize);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: config[provider].clientId,
      redirect_uri: redirectUri(c),
      scope: endpoints.scope,
      state,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      ...(provider === "google" ? { nonce } : {}),
    }).toString();
    return c.redirect(url.toString());
  });

  oauth.get(`/login/${provider}/callback`, async (c) => {
    const services = c.get("services");
    const { config } = services;
    const [state, verifier, nonce] = (getCookie(c, cookie(c, provider)) ?? "").split(".");
    deleteCookie(c, cookie(c, provider), cookieOptions(c));
    const code = c.req.query("code");
    const returned = c.req.query("state");
    if (!code || !returned || !state || !verifier || !nonce) {
      return c.text("Invalid OAuth state. Please try again.", 400);
    }
    if (!sameText(state, returned)) {
      return c.text("Invalid OAuth state. Please try again.", 400);
    }

    try {
      await limit(services, `oauth:${clientIp(c)}`, 30, 600);
      const { clientId, clientSecret } = config[provider];
      const tokens = (await json(endpoints.token, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri(c),
          code_verifier: verifier,
          client_id: clientId,
          client_secret: clientSecret,
        }),
      })) as { access_token?: unknown; id_token?: unknown };

      const profile =
        provider === "google"
          ? await googleProfile(String(tokens.id_token), clientId, nonce)
          : await githubProfile(String(tokens.access_token));
      const user = await upsertOAuthUser(services, provider, profile);
      await startSession(c, user.id);
      return c.redirect(`${config.appOrigin}/`);
    } catch (error) {
      console.error("OAuth callback:", error);
      return c.text("Authentication failed. Please try again.", 500);
    }
  });
}
