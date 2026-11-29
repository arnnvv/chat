// Writes Vercel's Build Output API format: one Node function for every path.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";

const out = new URL("../.vercel/output/", import.meta.url);
const fn = new URL("functions/api.func/", out);
const json = (path, value) =>
  writeFileSync(new URL(path), JSON.stringify(value, null, 2));

rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });
cpSync(new URL("../dist/", import.meta.url), fn, {
  recursive: true,
  filter: (path) => !path.endsWith("dev.mjs"),
});
json(new URL("package.json", fn), { type: "module" });
json(new URL(".vc-config.json", fn), {
  runtime: "nodejs24.x",
  handler: "vercel.mjs",
  launcherType: "Nodejs",
  shouldAddHelpers: false,
  supportsResponseStreaming: true,
  maxDuration: 30,
});
json(new URL("config.json", out), {
  version: 3,
  routes: [{ src: "/.*", dest: "/api" }],
});
