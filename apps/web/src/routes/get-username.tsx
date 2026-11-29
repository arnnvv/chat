import { AtSign } from "lucide-react";

import { changeUsernameAction } from "@/actions";
import { AuthFormComponent } from "@/components/AuthFormComponent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function GetUsernamePage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-8">
        <AuthFormComponent action={changeUsernameAction} onSuccessRedirect="/">
          <div className="mb-6 space-y-2 text-center">
            <h1 className="text-3xl font-bold text-black">Set Your Username</h1>
            <p className="text-sm text-black">
              Choose a unique username. Shouldn&apos;t start with google- or github-
            </p>
          </div>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="username" className="text-black">
                Username
              </Label>
              <div className="relative">
                <AtSign className="absolute top-1/2 left-3 -translate-y-1/2 transform text-black" />
                <Input
                  id="username"
                  name="username"
                  type="text"
                  placeholder="Pick a username"
                  className="pl-10 text-black"
                  required
                />
              </div>
            </div>
            <Button type="submit" className="w-full">
              Set Username
            </Button>
          </div>
        </AuthFormComponent>
      </div>
    </div>
  );
}
