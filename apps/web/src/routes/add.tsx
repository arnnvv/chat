import { addFriendAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AddFriendPage() {
  return (
    <ActionForm action={addFriendAction}>
      <main class="mx-auto w-full max-w-2xl px-4 py-8 md:px-8 md:py-10">
        <h1 class="mb-6 text-2xl font-semibold tracking-tight">Add a friend</h1>
        <Label for="friend-email" class="block">
          Friend's Email
        </Label>
        <div class="mt-2 flex max-w-md gap-2">
          <Input
            type="email"
            name="friend-email"
            id="friend-email"
            placeholder="Friend's email"
            required
          />
          <Button type="submit">Add</Button>
        </div>
      </main>
    </ActionForm>
  );
}
