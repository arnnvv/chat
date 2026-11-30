import { redirect } from "next/navigation";
import type { JSX } from "react";
import { getCurrentSession } from "@/actions";
import { OTPInput } from "@/components/OTPInput";
import { globalGETRateLimit } from "@/lib/request";

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function OTPPage() {
  if (!(await globalGETRateLimit())) return;
  const { user } = await getCurrentSession();
  if (!user) return redirect("/signup");
  if (user.verified) return redirect("/");
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50 p-4">
      <div className="w-full max-w-md text-center">
        <h1 className="text-4xl font-bold mb-6 text-gray-800">Enter OTP</h1>
        <OTPInput userEmail={user?.email} />
      </div>
    </div>
  );
}
