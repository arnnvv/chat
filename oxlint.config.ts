import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "jsx-a11y", "import", "vitest"],
  categories: { correctness: "error", suspicious: "error", perf: "warn" },
  options: { typeAware: true, typeCheck: true },
  ignorePatterns: ["**/dist/**", "**/.vercel/**", ".next/**", "next-env.d.ts"],
  rules: {
    "typescript/no-deprecated": "error",
    // Parsed JSON and IndexedDB records are typed by assertion throughout.
    "typescript/no-unsafe-type-assertion": "off",
    // Ratchet steps and pages must run one after another.
    "no-await-in-loop": "off",
    // Solid assigns these through `ref`.
    "no-unassigned-vars": "off",
    // `void value;` discards a value on purpose.
    "typescript/no-meaningless-void-operator": "off",
    // Style preferences, not bugs.
    "unicorn/consistent-function-scoping": "off",
    "unicorn/no-array-sort": "off",
    "unicorn/no-array-reverse": "off",
    "unicorn/prefer-add-event-listener": "off",
    "no-restricted-imports": [
      "error",
      { patterns: [{ group: ["./*", "../*"], message: "Use the @/ alias." }] },
    ],
    // Stylesheets are imported for their effect.
    "import/no-unassigned-import": [
      "error",
      { allow: ["**/*.css", "fake-indexeddb/auto", "@/trusted-types"] },
    ],
  },
  overrides: [
    // TanStack Virtual names its lifecycle for adapters this way.
    { files: ["apps/web/src/lib/virtualizer.ts"], rules: { "no-underscore-dangle": "off" } },
    {
      files: ["**/test/**"],
      rules: { "vitest/require-to-throw-message": "off" },
    },
    {
      // Wrappers and unlabeled one-character inputs, kept as they were.
      files: ["apps/web/src/components/**"],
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
