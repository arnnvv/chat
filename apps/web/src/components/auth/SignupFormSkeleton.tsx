import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Separator } from "@/components/ui/seperator";
import { Skeleton } from "@/components/ui/skeleton";

export function SignupFormSkeleton() {
  return (
    <Card class="w-full max-w-md animate-pulse border-none bg-gray-100 shadow-none">
      <CardHeader class="space-y-2 pb-6">
        <Skeleton height={36} width={100} class="mx-auto" />
        <Skeleton height={20} width={200} class="mx-auto" />
      </CardHeader>
      <CardContent class="space-y-8">
        <div class="space-y-4">
          <div class="space-y-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
          <div class="space-y-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
          <div class="space-y-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
        </div>
        <Skeleton height={40} class="mt-6" />
      </CardContent>
      <CardFooter class="flex flex-col items-center space-y-6">
        <Skeleton height={20} width={200} />
        <div class="w-full">
          <div class="relative py-4">
            <div class="absolute inset-0 flex items-center">
              <Separator class="w-full" />
            </div>
            <div class="relative flex justify-center text-xs uppercase">
              <span class="bg-gray-100 px-2 text-muted-foreground">Or sign up with</span>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-4">
            <Skeleton height={40} />
            <Skeleton height={40} />
          </div>
        </div>
      </CardFooter>
    </Card>
  );
}
