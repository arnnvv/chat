import { defineConfig } from "oxfmt";

export default defineConfig({
  printWidth: 80,
  sortImports: { newlinesBetween: false },
  ignorePatterns: [
    "**/dist/**",
    "**/.vercel/**",
    ".next/**",
    "docs/**",
    "bun.lock",
  ],
});
