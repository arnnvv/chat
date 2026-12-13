import type { ComponentProps, JSX } from "@solidjs/web";
import { createEffect, createSignal, omit, Show } from "solid-js";

import { cn } from "@/lib/utils";

type AvatarProps = Omit<ComponentProps<"span">, "class" | "children"> & {
  class?: string;
  src: string;
  alt?: string;
  /** Shown until the picture has loaded, or if it can't be. */
  children: JSX.Element;
};

export function Avatar(props: AvatarProps) {
  const [loaded, setLoaded] = createSignal<string | null>(null);

  // Loaded out of sight first, so that a broken picture is never seen.
  createEffect(
    () => props.src,
    (src) => {
      if (!src) return undefined;
      const image = new Image();
      image.addEventListener("load", () => setLoaded(src), { once: true });
      image.src = src;
      return () => {
        image.src = "";
      };
    },
  );

  return (
    <span
      {...omit(props, "class", "src", "alt", "children")}
      class={cn("relative flex h-10 w-10 shrink-0 overflow-hidden rounded-full", props.class)}
    >
      <Show
        when={props.src && loaded() === props.src}
        fallback={
          <span class="flex h-full w-full items-center justify-center rounded-full bg-secondary text-[0.8em] font-medium text-muted-foreground">
            {props.children}
          </span>
        }
      >
        <img src={props.src} alt={props.alt ?? ""} class="aspect-square h-full w-full" />
      </Show>
    </span>
  );
}
