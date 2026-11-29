import { resetPasswordAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function NewPasswordPage(props: { email: string }) {
  return (
    <div class="page-center-plain">
      <div class="form-page">
        <div class="text-center">
          <h2 class="form-title">Reset Password</h2>
          <p class="form-subtitle">Enter a new password for {props.email}</p>
        </div>
        <ActionForm reset action={resetPasswordAction} onSuccess={() => "/login"}>
          <input type="hidden" name="email" value={props.email} />
          <div class="stack-6">
            <div>
              <Label for="password" class="password-label">
                New Password
              </Label>
              <Input
                id="password"
                name="password"
                type="password"
                required
                class="password-input"
                placeholder="New Password"
              />
            </div>
            <div>
              <Label for="confirmPassword" class="password-label">
                Confirm New Password
              </Label>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                required
                class="password-input"
                placeholder="Confirm New Password"
              />
            </div>
            <div class="auth-skeleton-gap">
              <Button type="submit" class="form-submit">
                Reset Password
              </Button>
            </div>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}
