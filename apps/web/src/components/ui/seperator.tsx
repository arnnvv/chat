import { cn } from "@/lib/utils";

export const Separator = ({ className }: { className?: string }) => (
  <div className={cn("h-[1px] w-full shrink-0 bg-border", className)} />
);
