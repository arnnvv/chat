import { Skeleton } from "@/components/ui/skeleton";

export function PageLoading() {
  return (
    <div class="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 py-8 md:px-8 md:py-10">
      <Skeleton class="mb-3" height={32} width={220} />
      <Skeleton height={52} />
      <Skeleton height={52} />
    </div>
  );
}
