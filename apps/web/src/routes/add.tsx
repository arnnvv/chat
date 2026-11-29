import { addFriendAction } from "@/actions";
import { ActionForm } from "@/components/ActionForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AddFriendPage() {
  return (
    <ActionForm action={addFriendAction}>
      <main class="page-section">
        <h1 class="page-title">Add a friend</h1>
        <Label for="friend-email" class="add-label">
          Friend's Email
        </Label>
        <div class="add-row">
          <Input
            type="email"
            name="friend-email"
            id="friend-email"
            class="add-input"
            placeholder="Friend's email"
            required
          />
          <Button type="submit">Add</Button>
        </div>
      </main>
    </ActionForm>
  );
}
