import { resetPasswordAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function NewPasswordPage(props: { email: string }) {
  return (
    <div class="flex min-h-dvh items-center justify-center bg-background p-4">
      <div class="w-full max-w-sm space-y-6">
        <div class="text-center">
          <h2 class="text-2xl font-semibold tracking-tight">Reset Password</h2>
          <p class="mt-2 text-sm text-muted-foreground">Enter a new password for {props.email}</p>
        </div>
        <ActionForm reset action={resetPasswordAction} onSuccess={() => "/login"}>
          <input type="hidden" name="email" value={props.email} />
          <div class="space-y-4">
            <div>
              <Label for="password" class="block">
                New Password
              </Label>
              <Input
                id="password"
                name="password"
                type="password"
                required
                class="mt-1.5"
                placeholder="New Password"
              />
            </div>
            <div>
              <Label for="confirmPassword" class="block">
                Confirm New Password
              </Label>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                required
                class="mt-1.5"
                placeholder="Confirm New Password"
              />
            </div>
            <div class="pt-2">
              <Button type="submit" class="w-full">
                Reset Password
              </Button>
            </div>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}
