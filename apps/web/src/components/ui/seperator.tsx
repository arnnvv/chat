import { cn } from "@/lib/utils";

export const Separator = (props: { class?: string }) => (
  <div class={cn("separator separator-horizontal", props.class)} />
);
