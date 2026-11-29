import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Separator } from "@/components/ui/seperator";
import { Skeleton } from "@/components/ui/skeleton";

export function SignupFormSkeleton() {
  return (
    <Card class="auth-card-loading">
      <CardHeader class="auth-header">
        <Skeleton height={36} width={100} class="auth-skeleton-center" />
        <Skeleton height={20} width={200} class="auth-skeleton-center" />
      </CardHeader>
      <CardContent class="stack-8">
        <div class="stack-4">
          <div class="stack-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
          <div class="stack-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
          <div class="stack-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
        </div>
        <Skeleton height={40} class="auth-skeleton-gap" />
      </CardContent>
      <CardFooter class="auth-footer">
        <Skeleton height={20} width={200} />
        <div class="full-width">
          <div class="auth-divider">
            <div class="auth-divider-line">
              <Separator class="full-width" />
            </div>
            <div class="auth-divider-text">
              <span class="auth-divider-label">Or sign up with</span>
            </div>
          </div>
          <div class="auth-providers">
            <Skeleton height={40} />
            <Skeleton height={40} />
          </div>
        </div>
      </CardFooter>
    </Card>
  );
}
