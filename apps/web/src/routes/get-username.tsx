import { changeUsernameAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { AtSign } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function GetUsernamePage() {
  return (
    <div class="page-center-plain">
      <div class="form-page">
        <ActionForm reset action={changeUsernameAction} onSuccess={() => "/"}>
          <div class="username-header">
            <h1 class="username-title">Set Your Username</h1>
            <p class="username-text">
              Choose a unique username. Shouldn't start with google- or github-
            </p>
          </div>
          <div class="stack-4">
            <div class="stack-2">
              <Label for="username" class="text-black">
                Username
              </Label>
              <div class="relative">
                <AtSign class="username-icon" />
                <Input
                  id="username"
                  name="username"
                  type="text"
                  placeholder="Pick a username"
                  class="username-input"
                  required
                />
              </div>
            </div>
            <Button type="submit" class="full-width">
              Set Username
            </Button>
          </div>
        </ActionForm>
      </div>
    </div>
  );
}
