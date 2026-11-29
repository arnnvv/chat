/** For components whose classes a caller may add to. Plain conditions use Solid's `class`. */
export const cn = (...names: (string | undefined)[]) => names.filter(Boolean).join(" ");

/** An email as one path segment, leaving the @ readable. */
export const emailSegment = (email: unknown) =>
  encodeURIComponent(String(email)).replace(/%40/g, "@");

export const initial = (user: { username: string; email: string }) =>
  (user.username || user.email)[0];
