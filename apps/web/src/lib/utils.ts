import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// A font size also replaces an earlier line height, as in tailwind-merge 2.
const twMerge = extendTailwindMerge({
  extend: { conflictingClassGroups: { "font-size": ["leading"] } },
});

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
