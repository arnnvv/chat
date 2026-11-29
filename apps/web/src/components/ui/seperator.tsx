import { cn } from "@/lib/utils";

export const Separator = ({ className }: { className?: string }) => (
  <div className={cn("shrink-0 bg-border h-[1px] w-full", className)} />
);
