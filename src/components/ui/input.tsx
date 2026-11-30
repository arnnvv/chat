import {
  type ForwardedRef,
  forwardRef,
  type InputHTMLAttributes,
  type JSX,
} from "react";
import { cn } from "@/lib/utils";

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    { className, type, ...props }: InputProps,
    ref: ForwardedRef<HTMLInputElement>,
  ): JSX.Element => (
    <input
      type={type}
      className={cn("input", className)}
      ref={ref}
      {...props}
    />
  ),
);

Input.displayName = "Input";
