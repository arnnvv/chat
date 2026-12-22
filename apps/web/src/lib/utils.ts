export { clsx as cn } from "clsx";

/** An email as one path segment, leaving the @ readable. */
export const emailSegment = (email: unknown) =>
  encodeURIComponent(String(email)).replace(/%40/g, "@");

export const initial = (user: { username: string; email: string }) =>
  (user.username || user.email)[0];

/** A row in the sidebar. The current page's row is marked with aria-current. */
export const SIDEBAR_LINK =
  "flex min-w-0 items-center gap-3 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-accent aria-[current=page]:bg-secondary aria-[current=page]:font-medium";

/** How many of something are waiting. */
export const COUNT_BADGE =
  "ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-highlight px-1.5 text-[0.6875rem] font-semibold text-white tabular-nums";

/** Runs one task at a time, with a trailing run if another request arrived. */
export function coalesce(task: () => Promise<void>) {
  let running: Promise<void> | null = null;
  let again = false;
  return () => {
    again = true;
    if (!running) {
      running = Promise.resolve().then(async () => {
        try {
          while (again) {
            again = false;
            await task();
          }
        } finally {
          running = null;
        }
      });
    }
    return running;
  };
}
