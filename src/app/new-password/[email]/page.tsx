import { redirect } from "next/navigation";
import type { JSX } from "react";
import { getCurrentSession, resetPasswordAction } from "@/actions";
import { AuthFormComponent } from "@/components/AuthFormComponent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function Page(props: {
  params: Promise<{
    email: string;
  }>;
}) {
  const params = await props.params;
  const { session } = await getCurrentSession();
  if (session !== null) return redirect("/");
  const emailBAD = params.email;
  const email = decodeURIComponent(emailBAD);

  return (
    <div className="page-center-plain">
      <div className="form-page">
        <div className="text-center">
          <h2 className="form-title">Reset Password</h2>
          <p className="form-subtitle">Enter a new password for {email}</p>
        </div>
        <AuthFormComponent
          action={resetPasswordAction}
          onSuccessRedirect="/login"
        >
          <input type="hidden" name="email" value={email} />
          <div className="stack-6">
            <div>
              <Label htmlFor="password" className="password-label">
                New Password
              </Label>
              <Input
                id="password"
                name="password"
                type="password"
                required
                className="password-input"
                placeholder="New Password"
              />
            </div>
            <div>
              <Label htmlFor="confirmPassword" className="password-label">
                Confirm New Password
              </Label>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                required
                className="password-input"
                placeholder="Confirm New Password"
              />
            </div>
            <div className="auth-skeleton-gap">
              <Button type="submit" className="form-submit">
                Reset Password
              </Button>
            </div>
          </div>
        </AuthFormComponent>
      </div>
    </div>
  );
}
