import type { ComponentProps } from "@solidjs/web";
import { cva, type VariantProps } from "class-variance-authority";
import { omit, Show } from "solid-js";

import { Loader2 } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center rounded-md text-sm font-medium whitespace-nowrap ring-offset-background transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

type ButtonProps = Omit<ComponentProps<"button">, "class" | "disabled"> &
  VariantProps<typeof buttonVariants> & {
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
      class={cn(buttonVariants({ variant: props.variant, size: props.size }), props.class)}
    >
      <Show when={props.isLoading}>
        <Loader2 class="mr-2 h-4 w-4 animate-spin" />
      </Show>
      {props.children}
    </button>
  );
}
