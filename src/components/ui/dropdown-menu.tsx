"use client";

import {
  Content,
  Item,
  Portal,
  Root,
  Trigger,
} from "@radix-ui/react-dropdown-menu";
import {
  type ComponentPropsWithoutRef,
  type ComponentRef,
  forwardRef,
  type JSX,
} from "react";
import { cn } from "@/lib/utils";

const DropdownMenu = Root;
const DropdownMenuTrigger = Trigger;

const DropdownMenuContent = forwardRef<
  ComponentRef<typeof Content>,
  ComponentPropsWithoutRef<typeof Content>
>(
  ({ className, sideOffset = 4, ...props }, ref): JSX.Element => (
    <Portal>
      <Content
        ref={ref}
        sideOffset={sideOffset}
        className={cn("menu", className)}
        {...props}
      />
    </Portal>
  ),
);
DropdownMenuContent.displayName = Content.displayName;

const DropdownMenuItem = forwardRef<
  ComponentRef<typeof Item>,
  ComponentPropsWithoutRef<typeof Item>
>(
  ({ className, ...props }, ref): JSX.Element => (
    <Item ref={ref} className={cn("menu-item", className)} {...props} />
  ),
);
DropdownMenuItem.displayName = Item.displayName;

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
};
