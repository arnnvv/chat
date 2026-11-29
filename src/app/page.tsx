import { redirect } from "next/navigation";
import { getCurrentSession } from "@/actions";

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function Home() {
  const { user, session } = await getCurrentSession();
  if (session === null) return redirect("/login");
  if (!user.verified) return redirect("/email-verification");

  if (
    user.username.startsWith("google-") ||
    user.username.startsWith("github-")
  ) {
    return redirect("/get-username");
  }

  return redirect("/dashboard");
}
