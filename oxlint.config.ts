import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: [
    "typescript",
    "unicorn",
    "oxc",
    "react",
    "jsx-a11y",
    "import",
    "vitest",
  ],
  categories: { correctness: "error", suspicious: "error", perf: "warn" },
  options: { typeAware: true },
  ignorePatterns: ["**/dist/**", "**/.vercel/**", ".next/**", "next-env.d.ts"],
  rules: {
    // Parsed JSON and IndexedDB records are typed by assertion throughout.
    "typescript/no-unsafe-type-assertion": "off",
    // Ratchet steps and pages must run one after another.
    "no-await-in-loop": "off",
    // `void value;` marks an intentional effect dependency.
    "typescript/no-meaningless-void-operator": "off",
    // The React Compiler is not used.
    "react/set-state-in-effect": "off",
    "react/incompatible-library": "off",
    "react/exhaustive-effect-dependencies": "off",
    // Style preferences, not bugs.
    "unicorn/consistent-function-scoping": "off",
    "unicorn/no-array-sort": "off",
    "unicorn/no-array-reverse": "off",
    "unicorn/prefer-add-event-listener": "off",
    "no-restricted-imports": [
      "error",
      { patterns: [{ group: ["./*", "../*"], message: "Use the @/ alias." }] },
    ],
    // JSX needs no React import with the automatic runtime.
    "react/react-in-jsx-scope": "off",
    // Stylesheets are imported for their effect.
    "import/no-unassigned-import": [
      "error",
      { allow: ["**/*.css", "fake-indexeddb/auto"] },
    ],
  },
  overrides: [
    {
      files: ["**/test/**"],
      rules: { "vitest/require-to-throw-message": "off" },
    },
    {
      // Wrappers and unlabeled one-character inputs, kept as they were.
      files: ["apps/web/src/components/**", "apps/web/src/lib/navigation.tsx"],
      rules: {
        "jsx-a11y/anchor-has-content": "off",
        "jsx-a11y/control-has-associated-label": "off",
        "jsx-a11y/heading-has-content": "off",
        "jsx-a11y/label-has-associated-control": "off",
        "jsx-a11y/no-noninteractive-element-interactions": "off",
      },
    },
  ],
});
