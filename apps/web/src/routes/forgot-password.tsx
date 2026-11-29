import { ArrowLeft } from "lucide-react";

import { forgotPasswordAction } from "@/actions";
import { ForgotPasswordFormComponent } from "@/components/ForgotPasswordFormComponent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/lib/navigation";

export function ForgotPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <h2 className="mt-6 text-3xl font-extrabold text-black">Forgot Password</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Enter your email address and we&apos;ll send you a link to reset your password.
          </p>
        </div>
        <ForgotPasswordFormComponent action={forgotPasswordAction}>
          <div className="space-y-4">
            <div>
              <Label htmlFor="email" className="sr-only">
                Email address
              </Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                className="relative block w-full appearance-none rounded-md border border-input bg-background px-3 py-2 text-black placeholder:text-muted-foreground focus:border-input focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
                placeholder="example@example.com"
                required
              />
            </div>
            <div>
              <Button
                type="submit"
                className="w-full rounded-md border border-transparent bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:outline-none"
              >
                Send Reset Link
              </Button>
            </div>
          </div>
        </ForgotPasswordFormComponent>
        <div className="mt-4 text-center">
          <Link
            href="/login"
            className="flex items-center justify-center font-medium text-primary hover:text-primary/80"
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Login
          </Link>
        </div>
      </div>
    </div>
  );
}
