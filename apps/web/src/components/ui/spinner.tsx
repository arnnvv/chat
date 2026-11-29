import type { JSX } from "react";

export const Spinner = (): JSX.Element => (
  <div className="absolute inset-0 flex items-center justify-center bg-white/50">
    <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-gray-900"></div>
  </div>
);
