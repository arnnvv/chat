import { DropdownMenu as Menu } from "@kobalte/core/dropdown-menu";
import type { JSX } from "@solidjs/web";

import { cn } from "@/lib/utils";

export const DropdownMenu = (props: { children: JSX.Element }) => (
  <Menu placement="bottom-end" gutter={4}>
    {props.children}
  </Menu>
);

export const DropdownMenuTrigger = Menu.Trigger;

export const DropdownMenuContent = (props: { class?: string; children: JSX.Element }) => (
  <Menu.Portal>
    <Menu.Content
      class={cn(
        "z-50 min-w-32 overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-none",
        "data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-expanded:animate-in data-expanded:fade-in-0 data-expanded:zoom-in-95",
        props.class,
      )}
    >
      {props.children}
    </Menu.Content>
  </Menu.Portal>
);

export const DropdownMenuItem = (props: { onSelect: () => void; children: JSX.Element }) => (
  <Menu.Item class="outline-none" onSelect={() => props.onSelect()}>
    {props.children}
  </Menu.Item>
);
