import { redirect } from "next/navigation";
import type { JSX } from "react";
import { getCurrentSession } from "@/actions";
import { ForgotOTP } from "@/components/ForgotOTP";
import { globalGETRateLimit } from "@/lib/request";

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function Page(props: {
  params: Promise<{
    email: string;
  }>;
}) {
  if (!globalGETRateLimit()) return;
  const params = await props.params;
  const { session } = await getCurrentSession();
  if (session !== null) return redirect("/");
  const emailBAD = params.email;
  const email = decodeURIComponent(emailBAD);

  return (
    <div className="page-gradient">
      <div className="otp-page">
        <h1 className="otp-title">Enter OTP</h1>
        <ForgotOTP userEmail={email} />
      </div>
    </div>
  );
}
