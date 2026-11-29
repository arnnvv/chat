import { sessionStore } from "@chat/core/session-store";
import { createSignal } from "solid-js";
import { toast } from "solid-sonner";

import { Button } from "@/components/ui/button";

/** Shown instead of letting one account use another account's keys. */
export function OtherAccount(props: { onDone: () => void }) {
  const [isPending, setIsPending] = createSignal(false);

  const handleDelete = async () => {
    setIsPending(true);
    try {
      await sessionStore.clearAll();
      props.onDone();
    } catch {
      toast.error("Could not delete the stored data.");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div class="other-account">
      <div class="other-account-body">
        <h2 class="other-account-title">This browser is in use</h2>
        <p class="chat-partner-email">
          It holds another account's keys and messages, or those of a device that was removed. To
          keep them, sign in to that account, or use a different browser profile for this one.
        </p>
        <Button variant="destructive" isLoading={isPending()} onClick={handleDelete}>
          Permanently delete them and continue
        </Button>
      </div>
    </div>
  );
}
