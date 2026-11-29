import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { JSX } from "react";
import { addFriendAction, getCurrentSession } from "@/actions";
import { FormComponent } from "@/components/FormComponent";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const metadata: Metadata = {
  title: "Add friend",
  description: "Add a friend to your account",
};

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function Page() {
  const { user } = await getCurrentSession();
  if (!user) return redirect("/login");

  return (
    <FormComponent action={addFriendAction}>
      <main className="page-section">
        <h1 className="page-title">Add a friend</h1>
        <Label htmlFor="friend-email" className="add-label">
          Friend&apos;s Email
        </Label>
        <div className="add-row">
          <Input
            type="email"
            name="friend-email"
            id="friend-email"
            className="add-input"
            placeholder="Friend's email"
            required
          />
          <Button type="submit">Add</Button>
        </div>
      </main>
    </FormComponent>
  );
}
