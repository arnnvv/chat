import { AtSign } from "lucide-react";
import { redirect } from "next/navigation";
import type { JSX } from "react";
import { changeUsernameAction, getCurrentSession } from "@/actions";
import { AuthFormComponent } from "@/components/AuthFormComponent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function GetUsername() {
  const { session, user } = await getCurrentSession();
  if (session === null) return redirect("/login");
  if (
    !(
      user.username.startsWith("google-") || user.username.startsWith("github-")
    )
  )
    return redirect("/");

  return (
    <div className="page-center-plain">
      <div className="form-page">
        <AuthFormComponent action={changeUsernameAction} onSuccessRedirect="/">
          <div className="username-header">
            <h1 className="username-title">Set Your Username</h1>
            <p className="username-text">
              Choose a unique username. Shouldn&apos;t start with google- or
              github-
            </p>
          </div>
          <div className="stack-4">
            <div className="stack-2">
              <Label htmlFor="username" className="text-black">
                Username
              </Label>
              <div className="relative">
                <AtSign className="username-icon" />
                <Input
                  id="username"
                  name="username"
                  type="text"
                  placeholder="Pick a username"
                  className="username-input"
                  required
                />
              </div>
            </div>
            <Button type="submit" className="full-width">
              Set Username
            </Button>
          </div>
        </AuthFormComponent>
      </div>
    </div>
  );
}
