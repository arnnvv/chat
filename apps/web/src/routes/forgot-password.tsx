import { forgotPasswordAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { emailSegment } from "@/lib/utils";

export function ForgotPasswordPage() {
  return (
    <div class="page-center-plain">
      <div class="form-page">
        <div class="text-center">
          <h2 class="form-title">Forgot Password</h2>
          <p class="form-subtitle">
            Enter your email address and we'll send you a link to reset your password.
          </p>
        </div>
        <ActionForm
          reset
          action={forgotPasswordAction}
          onSuccess={(form) => `/forgot2/${emailSegment(form.get("email"))}`}
        >
          <div class="stack-4">
            <div>
              <Label for="email" class="sr-only">
                Email address
              </Label>
              <Input
                id="email"
                name="email"
                type="email"
                autocomplete="email"
                class="form-input"
                placeholder="example@example.com"
                required
              />
            </div>
            <div>
              <Button type="submit" class="form-submit">
                Send Reset Link
              </Button>
            </div>
          </div>
        </ActionForm>
        <div class="form-back">
          <a href="/login" class="form-back-link">
            <ArrowLeft class="icon-leading" />
            Back to Login
          </a>
        </div>
      </div>
    </div>
  );
}
