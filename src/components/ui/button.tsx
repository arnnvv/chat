import { Slot } from "@radix-ui/react-slot";
import { Loader2 } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  type ForwardedRef,
  forwardRef,
  type JSX,
} from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | "default"
    | "destructive"
    | "outline"
    | "secondary"
    | "ghost"
    | "link";
  size?: "default" | "sm" | "lg" | "icon";
  asChild?: boolean;
  isLoading?: boolean;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "default",
      size = "default",
      asChild = false,
      isLoading,
      children,
      ...props
    }: ButtonProps,
    ref: ForwardedRef<HTMLButtonElement>,
  ): JSX.Element => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        disabled={isLoading}
        className={cn(
          "button",
          `button-${variant}`,
          `button-size-${size}`,
          className,
        )}
        ref={ref}
        {...props}
      >
        {" "}
        {isLoading ? <Loader2 className="icon-spin" /> : null}
        {children}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button };
