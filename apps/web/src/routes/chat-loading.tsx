import { For } from "solid-js";

import { Skeleton } from "@/components/ui/skeleton";

const ROWS = [
  { mine: true, width: 150 },
  { mine: true, width: 110 },
  { mine: false, width: 180 },
  { mine: true, width: 140 },
  { mine: false, width: 120 },
];

export function ChatLoading() {
  return (
    <div class="flex min-h-0 flex-1 flex-col md:h-full">
      <div class="flex h-16 shrink-0 items-center gap-3 border-b px-4 md:px-6">
        <Skeleton circle width={36} height={36} />
        <Skeleton width={160} height={16} />
      </div>
      <div class="min-h-0 flex-1 overflow-hidden px-3 md:px-6">
        <div class="mx-auto w-full max-w-3xl space-y-3 pt-3">
          <For each={ROWS}>
            {(row) => (
              <div class={["flex items-end gap-2", { "flex-row-reverse": row.mine }]}>
                <Skeleton circle width={28} height={28} />
                <Skeleton width={row.width} height={34} borderRadius={16} />
              </div>
            )}
          </For>
        </div>
      </div>
      <div class="h-[3.75rem] shrink-0 border-t" />
    </div>
  );
}
