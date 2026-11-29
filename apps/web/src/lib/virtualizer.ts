import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  type VirtualItem,
  Virtualizer,
  type VirtualizerOptions,
} from "@tanstack/virtual-core";
import { type Accessor, createEffect, createSignal, onSettled, untrack } from "solid-js";

type Options = Pick<
  VirtualizerOptions<HTMLElement, HTMLElement>,
  "count" | "estimateSize" | "getItemKey" | "getScrollElement" | "overscan"
>;

interface Virtual {
  items: VirtualItem[];
  totalSize: number;
}

/** TanStack Virtual for Solid 2. Its own Solid adapter supports only Solid 1. */
export function createVirtualizer(options: Accessor<Options>) {
  const [virtual, setVirtual] = createSignal<Virtual>({ items: [], totalSize: 0 });

  const resolve = (changes: Options): VirtualizerOptions<HTMLElement, HTMLElement> => ({
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    ...changes,
    onChange: () => publish(),
  });
  const virtualizer = new Virtualizer(resolve(untrack(options)));
  const publish = () =>
    setVirtual({
      items: virtualizer.getVirtualItems(),
      totalSize: virtualizer.getTotalSize(),
    });

  createEffect(options, (changes) => {
    virtualizer.setOptions(resolve(changes));
    virtualizer._willUpdate();
    publish();
  });
  onSettled(() => virtualizer._didMount());

  return { virtual, measure: (element: HTMLElement | null) => virtualizer.measureElement(element) };
}
