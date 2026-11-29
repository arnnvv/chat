import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

import { cn } from "@/lib/utils";

export const Input = (props: Omit<ComponentProps<"input">, "class"> & { class?: string }) => (
  <input {...omit(props, "class")} class={cn("input", props.class)} />
);
