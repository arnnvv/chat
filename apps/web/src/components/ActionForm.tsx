import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createSignal, Show } from "solid-js";
import { toast } from "solid-sonner";

import type { ActionResult } from "@/actions";
import { Spinner } from "@/components/ui/spinner";

export function showResult(result: ActionResult) {
  const [show, id] = result.success
    ? [toast.success, "success-toast"]
    : [toast.error, "error-toast"];
  if (result.message) {
    show(result.message, { id, action: { label: "Close", onClick: () => toast.dismiss(id) } });
  }
}

/** A form that shows progress, says how it went, and may then go somewhere. */
export function ActionForm(props: {
  action: (form: FormData) => Promise<ActionResult>;
  onSuccess?: (form: FormData) => string;
  /** Whether to empty the fields once it has been answered. */
  reset?: boolean;
  children: JSX.Element;
}) {
  const navigate = useNavigate();
  const [isPending, setIsPending] = createSignal(false);

  const handleSubmit = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (isPending()) return;
    const data = new FormData(form);
    setIsPending(true);
    try {
      const result = await props.action(data);
      showResult(result);
      if (props.reset) form.reset();
      if (result.success && props.onSuccess) navigate(props.onSuccess(data));
    } catch {
      showResult({ success: false, message: "An unexpected error occurred" });
    } finally {
      setIsPending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      {props.children}
      <Show when={isPending()}>
        <Spinner />
      </Show>
    </form>
  );
}
