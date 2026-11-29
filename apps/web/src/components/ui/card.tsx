import type { ComponentProps } from "@solidjs/web";
import { omit } from "solid-js";

import { cn } from "@/lib/utils";

type DivProps = Omit<ComponentProps<"div">, "class"> & { class?: string };

export const Card = (props: DivProps) => (
  <div {...omit(props, "class")} class={cn("card", props.class)} />
);

export const CardHeader = (props: DivProps) => (
  <div {...omit(props, "class")} class={cn("card-header", props.class)} />
);

export const CardTitle = (props: Omit<ComponentProps<"h3">, "class"> & { class?: string }) => (
  <h3 {...omit(props, "class")} class={cn("card-title", props.class)} />
);

export const CardDescription = (props: Omit<ComponentProps<"p">, "class"> & { class?: string }) => (
  <p {...omit(props, "class")} class={cn("card-description", props.class)} />
);

export const CardContent = (props: DivProps) => (
  <div {...omit(props, "class")} class={cn("card-content", props.class)} />
);

export const CardFooter = (props: DivProps) => (
  <div {...omit(props, "class")} class={cn("card-footer", props.class)} />
);
