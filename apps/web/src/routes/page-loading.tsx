import { Skeleton } from "@/components/ui/skeleton";

export function PageLoading() {
  return (
    <div class="flex w-full flex-col gap-3">
      <Skeleton class="mb-4" height={60} width={500} />
      <Skeleton height={20} width={150} />
      <Skeleton height={50} width={400} />
    </div>
  );
}
