import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { createApp } from "@/app";
import type { Services } from "@/context";
import { createSql, type Sql } from "@/db";

export const APP = "https://app.example.com";
const API = "https://api.example.com";

export async function createServer() {
  const pg = new PGlite();
  for (const file of [
    "0000_baseline",
    "0001_vite_hono",
    "0001_vite_hono",
    "0002_friend_preview_index",
    "0003_device_sync_from",
    "0003_device_sync_from",
  ]) {
    const url = new URL(`../migrations/${file}.sql`, import.meta.url);
    await pg.exec(readFileSync(url, "utf8"));
  }
  const mails: { to: string; text: string }[] = [];
  const events: { channel: string; event: string; data: unknown }[] = [];
  const services: Services = {
    db: Object.assign(
      createSql((text, params) => pg.query(text, params)),
      {
        transaction: <T>(run: (sql: Sql) => Promise<T>) =>
          pg.transaction((tx) => run(createSql((text, params) => tx.query(text, params)))),
      },
    ),
    config: {
      appOrigin: APP,
      apiOrigin: API,
      secure: true,
      google: { clientId: "g", clientSecret: "s" },
      github: { clientId: "h", clientSecret: "s" },
    },
    sendMail: async (to, _subject, text) => void mails.push({ to, text }),
    publish: async (channels, event, data) => {
      for (const channel of channels) events.push({ channel, event, data });
    },
    publishBatch: async (batch) => {
      for (const { channel, name, data } of batch) events.push({ channel, event: name, data });
    },
    authorizeChannel: (_socket, channel) => ({ auth: channel }),
    uploadImage: async () => "https://x.ufs.sh/f/1",
    isPasswordBreached: async (password) => password === "password123",
  };
  const app = createApp(services);
  const lastCode = () => /OTP is (\w{8})/.exec(mails.at(-1)?.text ?? "")?.[1];

  /** A browser: keeps cookies and sends Origin. */
  function browser() {
    const jar = new Map<string, string>();
    const call = async (
      method: string,
      path: string,
      data?: unknown,
      headers: Record<string, string> = {},
    ) => {
      const response = await app.request(API + path, {
        method,
        headers: {
          origin: APP,
          "x-real-ip": "1.1.1.1",
          cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
          ...(data ? { "content-type": "application/json" } : {}),
          ...headers,
        },
        body: data ? JSON.stringify(data) : undefined,
      });
      for (const line of response.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
        if (/max-age=0/i.test(line)) jar.delete(name);
        else jar.set(name, value);
      }
      const text = await response.text();
      return {
        status: response.status,
        headers: response.headers,
        data: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text,
      };
    };
    return {
      jar,
      call,
      get: (path: string) => call("GET", path),
      post: (path: string, data: unknown = {}) => call("POST", path, data),
    };
  }

  async function member(name: string) {
    const b = browser();
    const email = `${name}@example.com`;
    await b.post("/auth/signup", {
      email,
      username: name,
      password: `pw-${name}-12345`,
    });
    await b.post("/auth/verify", { code: lastCode() });
    const { data } = await b.get("/me");
    return { ...b, email, user: data as { id: number; username: string } };
  }

  async function befriend(
    a: Awaited<ReturnType<typeof member>>,
    b: Awaited<ReturnType<typeof member>>,
  ) {
    await a.post("/friends/requests", { email: b.email });
    await b.post(`/friends/requests/${a.user.id}/accept`);
  }
  return {
    pg,
    services,
    app,
    mails,
    events,
    lastCode,
    browser,
    member,
    befriend,
  };
}
