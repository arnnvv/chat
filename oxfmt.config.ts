import { defineConfig } from "oxfmt";

export default defineConfig({
  sortImports: true,
  sortPackageJson: { sortScripts: true },
  ignorePatterns: ["**/dist/**", "**/.vercel/**", ".next/**", "docs/**", "bun.lock"],
});
