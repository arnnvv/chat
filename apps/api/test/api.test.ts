import { beforeEach, expect, it } from "vitest";

import { upsertOAuthUser } from "@/oauth";
import { hashPassword, verifyPassword } from "@/password";
import { createServer } from "@/test/harness";

let s: Awaited<ReturnType<typeof createServer>>;
beforeEach(async () => {
  s = await createServer();
});

const wrongCode = "AAAAAAAA";

it("verifies hashes from the previous argon2 package", async () => {
  const old =
    "$argon2id$v=19$m=19456,t=2,p=1$R39w7IUrChtG8MlaLwKIiA$oxNag5B5XG+eRpUd4fCT90NVu9Rkv4qbY7cM5WGM4rQ";
  expect(await verifyPassword(old, "p")).toBe(true);
  expect(await verifyPassword(old, "q")).toBe(false);
  expect(await verifyPassword(await hashPassword("x"), "x")).toBe(true);
});

it("sets a locked-down session cookie", async () => {
  const b = s.browser();
  const { headers } = await b.post("/auth/signup", {
    email: "A@Example.com",
    username: "a",
    password: "long-enough-1",
  });
  const cookie = headers.getSetCookie()[0];
  for (const part of ["__Host-session=", "HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) {
    expect(cookie).toContain(part);
  }
  expect((await b.get("/me")).data.email).toBe("a@example.com");
});

it("refuses other origins and ignores them in CORS", async () => {
  const a = await s.member("a");
  for (const origin of ["https://evil.example.com", "null", ""]) {
    const r = await a.call("POST", "/auth/logout", {}, { origin });
    expect(r.status).toBe(403);
    expect(r.headers.get("access-control-allow-origin")).not.toBe(origin || "*");
  }
  const ok = await a.get("/me");
  expect(ok.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
  expect(ok.headers.get("access-control-allow-credentials")).toBe("true");
});

it("requires a verified email for everything that matters", async () => {
  const b = s.browser();
  await b.post("/auth/signup", {
    email: "u@x.co",
    username: "u",
    password: "long-enough-1",
  });
  for (const path of ["/friends", "/devices", "/messages/sync", "/messages?with=1"]) {
    expect((await b.get(path)).status).toBe(403);
    expect((await s.browser().get(path)).status).toBe(401);
  }
});

it("rejects breached and short passwords", async () => {
  for (const password of ["password123", "short"]) {
    const r = await s.browser().post("/auth/signup", { email: "u@x.co", username: "u", password });
    expect(r.status).toBe(400);
  }
});

it("resets a password only with a code, once, and ends every session", async () => {
  const a = await s.member("a");
  const x = s.browser();
  expect(
    (
      await x.post("/auth/password/reset", {
        email: a.email,
        password: "attacker-pw-1",
      })
    ).status,
  ).toBe(400);
  await x.post("/auth/password/forgot", { email: a.email });
  const code = s.lastCode();
  expect((await x.post("/auth/password/verify", { email: a.email, code: wrongCode })).status).toBe(
    400,
  );
  const { data } = await x.post("/auth/password/verify", {
    email: a.email,
    code,
  });
  expect((await x.post("/auth/password/verify", { email: a.email, code })).status).toBe(400);
  const reset = { token: data.token, password: "brand-new-pw-1" };
  expect((await x.post("/auth/password/reset", reset)).status).toBe(200);
  expect((await x.post("/auth/password/reset", reset)).status).toBe(400);
  expect((await a.get("/me")).status).toBe(401);
  expect((await x.post("/auth/login", { email: a.email, password: "pw-a-12345" })).status).toBe(
    400,
  );
  expect(
    (
      await x.post("/auth/login", {
        email: a.email,
        password: "brand-new-pw-1",
      })
    ).status,
  ).toBe(200);
});

it("locks a code after five wrong guesses", async () => {
  const a = await s.member("a");
  const x = s.browser();
  await x.post("/auth/password/forgot", { email: a.email });
  const code = s.lastCode();
  for (let i = 0; i < 5; i++) {
    await x.post("/auth/password/verify", { email: a.email, code: wrongCode });
  }
  expect((await x.post("/auth/password/verify", { email: a.email, code })).status).toBe(400);
});

it("does not accept a verification code as a reset code", async () => {
  const b = s.browser();
  await b.post("/auth/signup", {
    email: "u@x.co",
    username: "u",
    password: "long-enough-1",
  });
  const r = await b.post("/auth/password/verify", {
    email: "u@x.co",
    code: s.lastCode(),
  });
  expect(r.status).toBe(400);
});

it("limits login attempts across addresses", async () => {
  const a = await s.member("a");
  const statuses = [];
  for (let i = 0; i < 12; i++) {
    const r = await s
      .browser()
      .call(
        "POST",
        "/auth/login",
        { email: a.email, password: "wrong-pass" },
        { "x-real-ip": `2.2.2.${i}` },
      );
    statuses.push(r.status);
  }
  expect(statuses.slice(0, 10)).toEqual(Array(10).fill(400));
  expect(statuses.slice(10)).toEqual([429, 429]);
});

it("evicts whoever pre-registered an email when its owner signs in", async () => {
  const attacker = s.browser();
  await attacker.post("/auth/signup", {
    email: "victim@x.co",
    username: "v",
    password: "attacker-pw-1",
  });
  const user = await upsertOAuthUser(s.services, "google", {
    id: "g1",
    email: "Victim@x.co",
    name: "Victim",
    picture: null,
  });
  expect(user).toMatchObject({
    verified: true,
    password_hash: null,
    google_id: "g1",
  });
  expect((await attacker.get("/me")).status).toBe(401);
  expect(
    (
      await attacker.post("/auth/login", {
        email: "victim@x.co",
        password: "attacker-pw-1",
      })
    ).status,
  ).toBe(400);
});

it("keeps a verified account's password when linking", async () => {
  const a = await s.member("a");
  const user = await upsertOAuthUser(s.services, "github", {
    id: "1",
    email: a.email,
    name: "a",
    picture: null,
  });
  expect(user.id).toBe(a.user.id);
  expect(user.password_hash).not.toBeNull();
  expect((await a.get("/me")).status).toBe(200);
});

it("checks OAuth state before anything else", async () => {
  const b = s.browser();
  const start = await b.get("/login/google");
  const url = new URL(start.headers.get("location") ?? "");
  expect(url.searchParams.get("redirect_uri")).toBe(
    "https://api.example.com/login/google/callback",
  );
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  const r = await b.get("/login/google/callback?code=x&state=forged");
  expect(r.status).toBe(400);
  expect(r.data).toBe("Invalid OAuth state. Please try again.");
});

it("lets people join only their own realtime channel", async () => {
  const a = await s.member("a");
  const auth = (channel: string) =>
    s.app.request("https://api.example.com/pusher/auth", {
      method: "POST",
      headers: {
        origin: "https://app.example.com",
        cookie: [...a.jar].map(([k, v]) => `${k}=${v}`).join("; "),
      },
      body: new URLSearchParams({ socket_id: "1.2", channel_name: channel }),
    });
  expect((await auth(`private-user__${a.user.id}`)).status).toBe(200);
  expect((await auth(`private-user__${a.user.id + 1}`)).status).toBe(403);
  expect((await auth("private-chat__1--2")).status).toBe(403);
});

it("keeps strangers out of chats, devices and key bundles", async () => {
  const [a, b] = [await s.member("a"), await s.member("b")];
  expect((await a.get(`/messages?with=${b.user.id}`)).status).toBe(403);
  expect((await a.get(`/messages?with=${b.user.id}&before=oops`)).status).toBe(403);
  expect((await a.get(`/devices/with/${b.user.id}`)).status).toBe(403);
  expect((await a.post("/devices/1/bundle")).status).toBe(404);
  expect((await a.call("DELETE", "/devices/1")).status).toBe(404);
  expect((await a.get("/messages?with=1%20OR%201=1")).status).toBe(400);
  await s.befriend(a, b);
  expect((await a.get(`/messages?with=${b.user.id}&before=oops`)).status).toBe(400);
});

it("lets only the recipient answer a friend request, once", async () => {
  const [a, b, c] = [await s.member("a"), await s.member("b"), await s.member("c")];
  await a.post("/friends/requests", { email: b.email });
  expect((await b.post("/friends/requests", { email: a.email })).status).toBe(409);
  expect((await c.post(`/friends/requests/${a.user.id}/accept`)).status).toBe(404);
  expect((await a.post(`/friends/requests/${a.user.id}/accept`)).status).toBe(404);
  expect((await b.post(`/friends/requests/${a.user.id}/accept`)).status).toBe(200);
  expect((await b.post(`/friends/requests/${a.user.id}/accept`)).status).toBe(404);
  const { data } = await a.get("/friends");
  expect(data).toMatchObject([{ id: b.user.id, lastMessage: null }]);
});
