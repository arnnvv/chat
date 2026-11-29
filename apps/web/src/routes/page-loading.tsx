import { Skeleton } from "@/components/ui/skeleton";

export function PageLoading() {
  return (
    <div class="page-loading">
      <Skeleton class="skeleton-gap" height={60} width={500} />
      <Skeleton height={20} width={150} />
      <Skeleton height={50} width={400} />
    </div>
  );
}
