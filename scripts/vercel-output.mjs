import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const out = new URL("../.vercel/output/", import.meta.url);
const web = new URL("../apps/web/.vercel/output/", import.meta.url);
const api = new URL("../apps/api/.vercel/output/functions/", import.meta.url);

rmSync(out, { recursive: true, force: true });
cpSync(web, out, { recursive: true });
cpSync(api, new URL("functions/", out), { recursive: true });
const config = new URL("config.json", out);
const output = JSON.parse(readFileSync(config, "utf8"));
output.routes.unshift(
  { src: "/api(?:/.*)?", dest: "/api" },
  { src: "/login/(?:google|github)/callback", dest: "/api" },
);
writeFileSync(config, JSON.stringify(output, null, 2));
