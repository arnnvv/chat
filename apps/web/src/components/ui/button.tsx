import type { ComponentProps } from "@solidjs/web";
import { omit, Show } from "solid-js";

import { Loader2 } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

type ButtonProps = Omit<ComponentProps<"button">, "class" | "disabled"> & {
  variant?: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link";
  size?: "default" | "sm" | "lg" | "icon";
  class?: string;
  disabled?: boolean;
  isLoading?: boolean;
};

export function Button(props: ButtonProps) {
  const rest = omit(props, "class", "variant", "size", "isLoading", "disabled", "children");
  return (
    <button
      {...rest}
      disabled={props.disabled ?? props.isLoading}
      class={cn(
        "button",
        `button-${props.variant ?? "default"}`,
        `button-size-${props.size ?? "default"}`,
        props.class,
      )}
    >
      <Show when={props.isLoading}>
        <Loader2 class="icon-spin" />
      </Show>
      {props.children}
    </button>
  );
}
