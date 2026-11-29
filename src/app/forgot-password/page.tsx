import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { JSX } from "react";
import { forgotPasswordAction, getCurrentSession } from "@/actions";
import { ForgotPasswordFormComponent } from "@/components/ForgotPasswordFormComponent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function Page() {
  const { session } = await getCurrentSession();
  if (session !== null) return redirect("/");

  return (
    <div className="page-center-plain">
      <div className="form-page">
        <div className="text-center">
          <h2 className="form-title">Forgot Password</h2>
          <p className="form-subtitle">
            Enter your email address and we&apos;ll send you a link to reset
            your password.
          </p>
        </div>
        <ForgotPasswordFormComponent action={forgotPasswordAction}>
          <div className="stack-4">
            <div>
              <Label htmlFor="email" className="sr-only">
                Email address
              </Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                className="form-input"
                placeholder="example@example.com"
                required
              />
            </div>
            <div>
              <Button type="submit" className="form-submit">
                Send Reset Link
              </Button>
            </div>
          </div>
        </ForgotPasswordFormComponent>
        <div className="form-back">
          <Link href="/login" className="form-back-link">
            <ArrowLeft className="icon-leading" />
            Back to Login
          </Link>
        </div>
      </div>
    </div>
  );
}
