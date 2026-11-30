import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";

import { auth } from "@/auth";
import type { Services } from "@/context";
import { friends } from "@/friends";
import { type Env, fail, requireVerified } from "@/http";
import { keys } from "@/keys";
import { messageRoutes } from "@/messages";
import { oauth } from "@/oauth";

export function createApp(services: Services) {
  const { appOrigin, secure } = services.config;
  const app = new Hono<Env>();
  const api = app.basePath(appOrigin === services.config.apiOrigin ? "/api" : "/");

  app.use(async (c, next) => {
    c.set("services", services);
    await next();
    // This origin serves data, never pages.
    c.header("Content-Security-Policy", "sandbox; default-src 'none'; frame-ancestors 'none'");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Cache-Control", "no-store");
    if (secure) {
      c.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
    }
  });
  app.use(
    cors({
      origin: appOrigin,
      credentials: true,
      allowMethods: ["GET", "POST", "DELETE"],
      allowHeaders: ["Content-Type"],
      maxAge: 7200,
    }),
  );
  // Browsers always send Origin with these, so a missing one is refused too.
  app.use(async (c, next) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
      c.req.header("origin") !== appOrigin
    ) {
      fail(403, "Wrong origin.");
    }
    await next();
  });
  app.use(
    bodyLimit({
      maxSize: 4 * 1024 * 1024,
      onError: () => fail(413, "Request is too large."),
    }),
  );

  api.get("/health", (c) => c.json({ ok: true }));
  api.route("/", auth);
  api.route("/", oauth);
  if (appOrigin === services.config.apiOrigin) {
    app.route("/", oauth);
  }
  api.route("/", friends);
  api.route("/", messageRoutes);
  api.route("/", keys);

  api.post("/pusher/auth", requireVerified, async (c) => {
    const form = await c.req.parseBody();
    const { socket_id: socketId, channel_name: channel } = form;
    if (
      typeof socketId !== "string" ||
      !/^\d+\.\d+$/.test(socketId) ||
      channel !== `private-user__${c.get("user").id}`
    ) {
      fail(403, "Not your channel.");
    }
    return c.json(services.authorizeChannel(socketId, channel) as object);
  });

  app.notFound((c) => c.json({ error: "Not found." }, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ error: error.message }, error.status);
    }
    console.error(error);
    return c.json({ error: "Something went wrong. Please try again." }, 500);
  });
  return app;
}
