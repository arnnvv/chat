// Writes Vercel's Build Output API format: static files and a strict CSP.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { loadEnvFile } from "node:process";

const envFile = new URL("../../../.env", import.meta.url);
if (!process.env.VERCEL && existsSync(envFile)) {
  loadEnvFile(envFile);
}

function need(key) {
  const value = process.env[key];
  if (!value) {
    throw new Error(`${key} must be set to build the web app.`);
  }
  return value;
}

const singleOrigin = process.env.CHAT_SINGLE_ORIGIN === "1";
const api = singleOrigin ? "'self'" : new URL(need("VITE_API_ORIGIN")).origin;
need("VITE_PUSHER_KEY");
const cluster = need("VITE_PUSHER_CLUSTER");
if (process.env.VERCEL && !singleOrigin && !api.startsWith("https:")) {
  throw new Error("VITE_API_ORIGIN must use https.");
}
if (!/^[a-z0-9]+$/.test(cluster)) {
  throw new Error("VITE_PUSHER_CLUSTER is not a cluster name.");
}

const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https://*.ufs.sh https://utfs.io https://lh3.googleusercontent.com https://avatars.githubusercontent.com",
  `connect-src ${api} wss://ws-${cluster}.pusher.com`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types solid",
].join("; ");

const out = new URL("../.vercel/output/", import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(new URL("../dist/", import.meta.url), new URL("static/", out), {
  recursive: true,
});
writeFileSync(
  new URL("config.json", out),
  JSON.stringify(
    {
      version: 3,
      routes: [
        {
          src: "/(.*)",
          headers: {
            "Content-Security-Policy": csp,
            "Cross-Origin-Opener-Policy": "same-origin",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
            "Referrer-Policy": "no-referrer",
            "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
          },
          continue: true,
        },
        {
          src: "/assets/(.*)",
          headers: { "Cache-Control": "public, max-age=31536000, immutable" },
          continue: true,
        },
        { handle: "filesystem" },
        { src: "/assets/(.*)", status: 404 },
        { src: "/(.*)", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);
