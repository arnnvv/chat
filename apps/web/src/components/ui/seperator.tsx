import { cn } from "@/lib/utils";

export const Separator = (props: { class?: string }) => (
  <div class={cn("h-px w-full shrink-0 bg-border", props.class)} />
);
