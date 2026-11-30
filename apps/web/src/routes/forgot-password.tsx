import { forgotPasswordAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { emailSegment } from "@/lib/utils";

export function ForgotPasswordPage() {
  return (
    <div class="flex min-h-screen items-center justify-center bg-background p-4">
      <div class="w-full max-w-md space-y-8">
        <div class="text-center">
          <h2 class="mt-6 text-3xl font-extrabold text-black">Forgot Password</h2>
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
                class="relative block w-full appearance-none rounded-md border border-input bg-background px-3 py-2 text-black placeholder:text-muted-foreground focus:border-input focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
                placeholder="example@example.com"
                required
              />
            </div>
            <div>
              <Button
                type="submit"
                class="w-full rounded-md border border-transparent bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:outline-none"
              >
                Send Reset Link
              </Button>
            </div>
          </div>
        </ActionForm>
        <div class="mt-4 text-center">
          <a
            href="/login"
            class="flex items-center justify-center font-medium text-primary hover:text-primary/80"
          >
            <ArrowLeft class="mr-2 h-4 w-4" />
            Back to Login
          </a>
        </div>
      </div>
    </div>
  );
}
