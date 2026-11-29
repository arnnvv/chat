import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// A font size also replaces an earlier line height, as in tailwind-merge 2.
const twMerge = extendTailwindMerge({
  extend: { conflictingClassGroups: { "font-size": ["leading"] } },
});

/** For classes a caller may override. Plain conditions use Solid's `class`. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** An email as one path segment, leaving the @ readable. */
export const emailSegment = (email: unknown) =>
  encodeURIComponent(String(email)).replace(/%40/g, "@");

export const initial = (user: { username: string; email: string }) =>
  (user.username || user.email)[0];
