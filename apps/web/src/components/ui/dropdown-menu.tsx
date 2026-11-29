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
    <Menu.Content class={cn("menu", props.class)}>{props.children}</Menu.Content>
  </Menu.Portal>
);

export const DropdownMenuItem = (props: { onSelect: () => void; children: JSX.Element }) => (
  <Menu.Item class="menu-item" onSelect={() => props.onSelect()}>
    {props.children}
  </Menu.Item>
);
