import type { LabelHTMLAttributes, MouseEvent } from "react";
import { cn } from "@/lib/utils";

export const Label = ({
  className,
  ...props
}: LabelHTMLAttributes<HTMLLabelElement>) => (
  // biome-ignore lint/a11y/noLabelWithoutControl: callers pass htmlFor
  <label
    className={cn(
      "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
      className,
    )}
    onMouseDown={(event: MouseEvent) => {
      // Double-clicking a label must not select its text.
      if (event.detail > 1) event.preventDefault();
    }}
    {...props}
  />
);
