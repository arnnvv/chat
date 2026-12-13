import { forgotPasswordAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { emailSegment } from "@/lib/utils";

export function ForgotPasswordPage() {
  return (
    <div class="flex min-h-dvh items-center justify-center bg-background p-4">
      <div class="w-full max-w-sm space-y-6">
        <div class="text-center">
          <h2 class="text-2xl font-semibold tracking-tight">Forgot Password</h2>
          <p class="mt-2 text-sm text-muted-foreground">
            Enter your email address and we'll send you a link to reset your password.
          </p>
        </div>
        <ActionForm
          reset
          action={forgotPasswordAction}
          onSuccess={(form) => `/forgot2/${emailSegment(form.get("email"))}`}
        >
          <div class="space-y-4">
            <div>
              <Label for="email" class="sr-only">
                Email address
              </Label>
              <Input
                id="email"
                name="email"
                type="email"
                autocomplete="email"
                placeholder="example@example.com"
                required
              />
            </div>
            <div>
              <Button type="submit" class="w-full">
                Send Reset Link
              </Button>
            </div>
          </div>
        </ActionForm>
        <div class="text-center">
          <a
            href="/login"
            class="inline-flex items-center justify-center text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft class="mr-2 h-4 w-4" />
            Back to Login
          </a>
        </div>
      </div>
    </div>
  );
}
