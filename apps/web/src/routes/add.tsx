import { addFriendAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AddFriendPage() {
  return (
    <ActionForm action={addFriendAction}>
      <main class="pt-8">
        <h1 class="mb-8 text-5xl font-bold">Add a friend</h1>
        <Label for="friend-email" class="block text-sm leading-6 font-medium text-gray-900">
          Friend's Email
        </Label>
        <div class="mt-2 flex gap-4">
          <Input
            type="email"
            name="friend-email"
            id="friend-email"
            class="block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-gray-300 ring-inset placeholder:text-gray-400 focus:ring-2 focus:ring-cyan-300 focus:ring-inset sm:text-sm sm:leading-6"
            placeholder="Friend's email"
            required
          />
          <Button type="submit">Add</Button>
        </div>
      </main>
    </ActionForm>
  );
}
