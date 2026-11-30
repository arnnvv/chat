import { setTrustedTypesPolicy } from "@solidjs/web";

declare global {
  interface Window {
    /** Missing in browsers without Trusted Types, and in TypeScript. */
    trustedTypes?: {
      createPolicy(
        name: string,
        rules: { createHTML: (html: string) => string },
      ): { createHTML: (html: string) => string };
    };
  }
}

// Solid builds elements from templates compiled into the bundle. The CSP lets
// only this policy create HTML, and nothing but Solid is given it.
if (window.trustedTypes) {
  setTrustedTypesPolicy(
    window.trustedTypes.createPolicy("solid", { createHTML: (html: string) => html }),
  );
}
