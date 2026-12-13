import { Skeleton } from "@/components/ui/skeleton";

export function PageLoading() {
  return (
    <div class="flex w-full max-w-2xl flex-col gap-3 px-3 py-6 md:px-6 md:py-8">
      <Skeleton class="mb-3" height={32} width={220} />
      <Skeleton height={52} />
      <Skeleton height={52} />
    </div>
  );
}
