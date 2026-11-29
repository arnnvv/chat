import { sessionStore } from "@chat/core/session-store";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Shown instead of letting one account use another account's keys. */
export function OtherAccount({ onDone }: { onDone: () => void }) {
  const [isPending, setIsPending] = useState(false);

  const handleDelete = async () => {
    setIsPending(true);
    try {
      await sessionStore.clearAll();
      onDone();
    } catch {
      toast.error("Could not delete the stored data.");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="w-full h-full flex items-center justify-center p-4">
      <div className="max-w-md space-y-4">
        <h2 className="text-2xl font-bold">This browser is in use</h2>
        <p className="text-sm text-gray-600">
          It holds another account's keys and messages, or those of a device
          that was removed. To keep them, sign in to that account, or use a
          different browser profile for this one.
        </p>
        <Button
          variant="destructive"
          isLoading={isPending}
          onClick={handleDelete}
        >
          Permanently delete them and continue
        </Button>
      </div>
    </div>
  );
}
