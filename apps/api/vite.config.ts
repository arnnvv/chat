import { defineConfig } from "vite";

// One self-contained file per entry, so the deployment needs no node_modules.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: true,
    target: "node24",
    minify: false,
    rolldownOptions: {
      input: { vercel: "src/vercel.ts", dev: "src/dev.ts" },
      output: { format: "es", entryFileNames: "[name].mjs" },
    },
  },
});
