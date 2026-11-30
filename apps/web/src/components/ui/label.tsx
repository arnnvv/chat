import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

import { cn } from "@/lib/utils";

export const Label = (props: Omit<ComponentProps<"label">, "class"> & { class?: string }) => (
  <label
    {...omit(props, "class")}
    class={cn(
      "text-sm leading-none font-medium peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
      props.class,
    )}
    onMouseDown={(event) => {
      // Double-clicking a label must not select its text.
      if (event.detail > 1) event.preventDefault();
    }}
  />
);
