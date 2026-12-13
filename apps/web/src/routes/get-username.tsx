import { changeUsernameAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { AtSign } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function GetUsernamePage() {
  return (
    <div class="flex min-h-dvh items-center justify-center bg-background p-4">
      <div class="w-full max-w-sm">
        <ActionForm reset action={changeUsernameAction} onSuccess={() => "/"}>
          <div class="mb-6 space-y-2 text-center">
            <h1 class="text-2xl font-semibold tracking-tight">Set Your Username</h1>
            <p class="text-sm text-muted-foreground">
              Choose a unique username. Shouldn't start with google- or github-
            </p>
          </div>
          <div class="space-y-4">
            <div class="space-y-2">
              <Label for="username">Username</Label>
              <div class="relative">
                <AtSign class="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="username"
                  name="username"
                  type="text"
                  placeholder="Pick a username"
                  class="pl-9"
                  required
                />
              </div>
            </div>
            <Button type="submit" class="w-full">
              Set Username
            </Button>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}
