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
        "z-50 min-w-40 overflow-hidden rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none",
        "data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-expanded:animate-in data-expanded:fade-in-0 data-expanded:zoom-in-95",
        props.class,
      )}
    >
      {props.children}
    </Menu.Content>
  </Menu.Portal>
);

export const DropdownMenuItem = (props: { onSelect: () => void; children: JSX.Element }) => (
  <Menu.Item
    class="flex h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 outline-none data-highlighted:bg-accent"
    onSelect={() => props.onSelect()}
  >
    {props.children}
  </Menu.Item>
);
