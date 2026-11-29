import { resetPasswordAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function NewPasswordPage(props: { email: string }) {
  return (
    <div class="flex min-h-screen items-center justify-center bg-background p-4">
      <div class="w-full max-w-md space-y-8">
        <div class="text-center">
          <h2 class="mt-6 text-3xl font-extrabold text-black">Reset Password</h2>
          <p class="mt-2 text-sm text-muted-foreground">Enter a new password for {props.email}</p>
        </div>
        <ActionForm reset action={resetPasswordAction} onSuccess={() => "/login"}>
          <input type="hidden" name="email" value={props.email} />
          <div class="space-y-6">
            <div>
              <Label for="password" class="block text-sm font-medium text-gray-700">
                New Password
              </Label>
              <Input
                id="password"
                name="password"
                type="password"
                required
                class="mt-1 block w-full rounded-md border border-input bg-background text-black placeholder:text-muted-foreground focus:border-input focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
                placeholder="New Password"
              />
            </div>
            <div>
              <Label for="confirmPassword" class="block text-sm font-medium text-gray-700">
                Confirm New Password
              </Label>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                required
                class="mt-1 block w-full rounded-md border border-input bg-background text-black placeholder:text-muted-foreground focus:border-input focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
                placeholder="Confirm New Password"
              />
            </div>
            <div class="mt-6">
              <Button
                type="submit"
                class="w-full rounded-md border border-transparent bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:outline-none"
              >
                Reset Password
              </Button>
            </div>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}
