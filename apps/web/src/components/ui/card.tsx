import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

import { cn } from "@/lib/utils";

type DivProps = Omit<ComponentProps<"div">, "class"> & { class?: string };

export const Card = (props: DivProps) => (
  <div {...omit(props, "class")} class={cn("text-card-foreground", props.class)} />
);

export const CardHeader = (props: DivProps) => (
  <div {...omit(props, "class")} class={cn("flex flex-col space-y-1.5", props.class)} />
);

export const CardTitle = (props: Omit<ComponentProps<"h3">, "class"> & { class?: string }) => (
  <h3
    {...omit(props, "class")}
    class={cn("font-semibold tracking-tight", props.class ?? "text-xl leading-tight")}
  />
);

export const CardDescription = (props: Omit<ComponentProps<"p">, "class"> & { class?: string }) => (
  <p {...omit(props, "class")} class={cn("text-sm text-muted-foreground", props.class)} />
);

export const CardContent = (props: DivProps) => (
  <div {...omit(props, "class")} class={cn(props.class)} />
);

export const CardFooter = (props: DivProps) => (
  <div {...omit(props, "class")} class={cn("flex items-center pt-6", props.class)} />
);
