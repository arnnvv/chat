import type { ComponentProps, JSX } from "@solidjs/web";
import { createSignal, omit, Show } from "solid-js";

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

  return (
    <span
      {...omit(props, "class", "src", "alt", "children")}
      class={cn("relative flex shrink-0 overflow-hidden rounded-full", props.class ?? "size-10")}
    >
      <span
        class={[
          "flex h-full w-full items-center justify-center rounded-full bg-secondary text-[0.8em] font-medium text-muted-foreground",
          { invisible: loaded() === props.src },
        ]}
        aria-hidden={loaded() === props.src ? "true" : undefined}
      >
        {props.children}
      </span>
      <Show when={props.src} keyed>
        {(src) => (
          <img
            src={src}
            alt={props.alt ?? ""}
            decoding="async"
            loading="lazy"
            class={[
              "absolute inset-0 aspect-square h-full w-full",
              { invisible: loaded() !== src },
            ]}
            onLoad={() => setLoaded(src)}
            onError={() => setLoaded(null)}
          />
        )}
      </Show>
    </span>
  );
}
