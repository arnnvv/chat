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
      <div class="flex h-14 shrink-0 items-center gap-3 border-b px-3 md:pl-6">
        <Skeleton circle width={32} height={32} />
        <Skeleton width={160} height={16} />
      </div>
      <div class="min-h-0 flex-1 overflow-hidden px-3 md:px-6">
        <div class="space-y-3 pt-3">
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
      <div class="h-15 shrink-0" />
    </div>
  );
}
