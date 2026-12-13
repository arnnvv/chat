import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

import { cn } from "@/lib/utils";

export const Input = (props: Omit<ComponentProps<"input">, "class"> & { class?: string }) => (
  <input
    {...omit(props, "class")}
    class={cn(
      "flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-base placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 md:h-9 md:text-sm",
      props.class,
    )}
  />
);
