import type { JSX } from "react";
import Skeleton from "react-loading-skeleton";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/seperator";
import "react-loading-skeleton/dist/skeleton.css";

export function SignupFormSkeleton() {
  return (
    <Card className="auth-card-loading">
      <CardHeader className="auth-header">
        <Skeleton height={36} width={100} className="auth-skeleton-center" />
        <Skeleton height={20} width={200} className="auth-skeleton-center" />
      </CardHeader>
      <CardContent className="stack-8">
        <div className="stack-4">
          <div className="stack-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
          <div className="stack-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
          <div className="stack-2">
            <Skeleton height={20} width={80} />
            <Skeleton height={40} />
          </div>
        </div>
        <Skeleton height={40} className="auth-skeleton-gap" />
      </CardContent>
      <CardFooter className="auth-footer">
        <Skeleton height={20} width={200} />
        <div className="full-width">
          <div className="auth-divider">
            <div className="auth-divider-line">
              <Separator className="full-width" />
            </div>
            <div className="auth-divider-text">
              <span className="auth-divider-label">Or sign up with</span>
            </div>
          </div>
          <div className="auth-providers">
            <Skeleton height={40} />
            <Skeleton height={40} />
          </div>
        </div>
      </CardFooter>
    </Card>
  );
}
