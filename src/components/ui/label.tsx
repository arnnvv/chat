"use client";
import { type LabelProps, Root } from "@radix-ui/react-label";
import {
  type ComponentPropsWithoutRef,
  type ComponentRef,
  type ForwardedRef,
  forwardRef,
  type JSX,
  type RefAttributes,
} from "react";
import { cn } from "@/lib/utils";

export const Label = forwardRef<
  ComponentRef<typeof Root>,
  ComponentPropsWithoutRef<typeof Root>
>(
  (
    {
      className,
      ...props
    }: Omit<LabelProps & RefAttributes<HTMLLabelElement>, "ref">,
    ref: ForwardedRef<HTMLLabelElement>,
  ): JSX.Element => (
    <Root ref={ref} className={cn("label", className)} {...props} />
  ),
);
Label.displayName = Root.displayName;
