import { Github } from "lucide-react";
import Link from "next/link";
import type { JSX } from "react";
import { Suspense } from "react";
import { signUpAction } from "@/actions";
import { AuthFormComponent } from "@/components/AuthFormComponent";
import { AuthPageWrapper } from "@/components/auth/AuthPageWrapper";
import { SignupFormSkeleton } from "@/components/auth/SignupFormSkeleton";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/seperator";

function SignupForm() {
  return (
    <Card className="auth-card">
      <CardHeader className="auth-header">
        <CardTitle className="auth-title">Sign Up</CardTitle>
        <p className="auth-subtitle">Create an account to get started</p>
      </CardHeader>
      <CardContent className="stack-8">
        <AuthFormComponent action={signUpAction} onSuccessRedirect="/">
          <div className="stack-4">
            <div className="stack-2">
              <Label htmlFor="email" className="auth-label">
                Email
              </Label>
              <Input
                name="email"
                id="email"
                placeholder="email@example.com"
                type="email"
                required
                className="auth-input"
              />
            </div>
            <div className="stack-2">
              <Label htmlFor="name" className="auth-label">
                Username
              </Label>
              <Input
                name="username"
                id="username"
                placeholder="Pick a Username"
                type="text"
                required
                className="auth-input"
              />
            </div>
            <div className="stack-2">
              <Label htmlFor="password" className="auth-label">
                Password
              </Label>
              <Input
                type="password"
                name="password"
                id="password"
                placeholder="**********"
                required
                className="auth-input"
              />
            </div>
          </div>
          <Button type="submit" className="auth-submit">
            Sign Up
          </Button>
        </AuthFormComponent>
      </CardContent>
      <CardFooter className="auth-footer">
        <p className="text-muted">
          Already have an account?{" "}
          <Link href="/login" className="auth-link">
            Login
          </Link>
        </p>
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
            <a href="/login/google" className="full-width">
              <Button variant="outline" className="auth-provider">
                <svg className="icon-leading-lg" viewBox="0 0 24 24">
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    fill="#EA4335"
                  />
                  <path d="M1 1h22v22H1z" fill="none" />
                </svg>
                Google
              </Button>
            </a>
            <a href="/login/github" className="full-width">
              <Button variant="outline" className="auth-provider">
                <Github className="icon-leading-lg" />
                GitHub
              </Button>
            </a>
          </div>
        </div>
      </CardFooter>
    </Card>
  );
}

export default function Page() {
  return (
    <div className="page-center">
      <Suspense fallback={<SignupFormSkeleton />}>
        <AuthPageWrapper>
          <SignupForm />
        </AuthPageWrapper>
      </Suspense>
    </div>
  );
}
