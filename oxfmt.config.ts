import { defineConfig } from "oxfmt";

export default defineConfig({
  sortImports: true,
  sortTailwindcss: {
    stylesheet: "./apps/web/src/styles.css",
    functions: ["cn", "cva"],
  },
  sortPackageJson: { sortScripts: true },
  ignorePatterns: ["**/dist/**", "**/.vercel/**", "docs/**", "bun.lock"],
});
