import type { SafeUser } from "@chat/core/types";
import { createRouter, defineRoute, useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, Errored, lazy, Loading, Show } from "solid-js";

import { getNewPassword } from "@/actions";
import { LoginFormSkeleton } from "@/components/auth/LoginFormSkeleton";
import { SignupFormSkeleton } from "@/components/auth/SignupFormSkeleton";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { Spinner } from "@/components/ui/spinner";
import { EmailVerificationPage } from "@/routes/email-verification";
import { ForgotPasswordPage } from "@/routes/forgot-password";
import { ForgotOTPPage } from "@/routes/forgot2";
import { GetUsernamePage } from "@/routes/get-username";
import { LoginPage } from "@/routes/login";
import { NewPasswordPage } from "@/routes/new-password";
import { NotFound } from "@/routes/not-found";
import { SignupPage } from "@/routes/signup";
import { getGuest, getHome, getMember, getUnnamed, getUnverified, MemberContext } from "@/session";

/** Shows a page once what it needs has been answered, unless that redirects. */
function Ready<T>(props: {
  needs: () => Promise<T>;
  fallback?: JSX.Element;
  children: (value: () => NonNullable<T>) => JSX.Element;
}) {
  const value = createMemo(() => props.needs());
  return (
    <Loading fallback={props.fallback ?? <Spinner />}>
      <Show when={value()}>{(current) => props.children(current)}</Show>
    </Loading>
  );
}

const RecentChatsPage = lazy(() => import("@/components/RecentChats"), {
  export: "RecentChatsPage",
});

const AddFriendPage = lazy(() => import("@/routes/add"), { export: "AddFriendPage" });

const ChatPage = lazy(() => import("@/routes/chat"), { export: "ChatPage" });

const DashboardLayout = lazy(() => import("@/routes/dashboard"), { export: "DashboardLayout" });

const RequestsPage = lazy(() => import("@/routes/requests"), { export: "RequestsPage" });

const SetupDevicePage = lazy(() => import("@/routes/setup-device"), { export: "SetupDevicePage" });

const AuthSkeleton = (props: { children: JSX.Element }) => (
  <div class="flex min-h-dvh items-center justify-center bg-background p-4">{props.children}</div>
);

const Member = (props: { children: JSX.Element }) => (
  <Ready needs={() => getMember()}>
    {(user: () => SafeUser) => <MemberContext value={user}>{props.children}</MemberContext>}
  </Ready>
);

function App(props: { children?: JSX.Element }) {
  const location = useLocation();
  createEffect(
    () => location.pathname,
    (path) => {
      document.title = path.startsWith("/dashboard/add")
        ? "Add friend"
        : path.startsWith("/dashboard")
          ? "Dashboard"
          : "CHAT";
    },
  );

  return (
    <>
      <Errored
        fallback={(error, reset) => (
          <div class="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
            <p>{messageOf(error())}</p>
            <Button onClick={reset}>Try again</Button>
          </div>
        )}
      >
        <Loading fallback={<Spinner />}>{props.children}</Loading>
      </Errored>
      <Toaster />
    </>
  );
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something broke.");

export const Router = createRouter({
  routes: [
    { path: "/", component: () => <Ready needs={() => getHome()}>{() => null}</Ready> },
    {
      path: "/login",
      component: () => (
        <Ready
          needs={() => getGuest("/dashboard")}
          fallback={
            <AuthSkeleton>
              <LoginFormSkeleton />
            </AuthSkeleton>
          }
        >
          {() => <LoginPage />}
        </Ready>
      ),
    },
    {
      path: "/signup",
      component: () => (
        <Ready
          needs={() => getGuest("/dashboard")}
          fallback={
            <AuthSkeleton>
              <SignupFormSkeleton />
            </AuthSkeleton>
          }
        >
          {() => <SignupPage />}
        </Ready>
      ),
    },
    {
      path: "/forgot-password",
      component: () => <Ready needs={() => getGuest("/")}>{() => <ForgotPasswordPage />}</Ready>,
    },
    defineRoute({
      path: "/forgot2/:email",
      component: (props) => (
        <Ready needs={() => getGuest("/")}>
          {() => <ForgotOTPPage email={props.params.email} />}
        </Ready>
      ),
    }),
    defineRoute({
      path: "/new-password/:email",
      component: (props) => (
        <Ready needs={() => getNewPassword(props.params.email)}>
          {() => <NewPasswordPage email={props.params.email} />}
        </Ready>
      ),
    }),
    {
      path: "/email-verification",
      component: () => (
        <Ready needs={() => getUnverified()}>
          {(user: () => SafeUser) => <EmailVerificationPage email={user().email} />}
        </Ready>
      ),
    },
    {
      path: "/get-username",
      component: () => <Ready needs={() => getUnnamed()}>{() => <GetUsernamePage />}</Ready>,
    },
    {
      path: "/setup-device",
      component: () => (
        <Member>
          <SetupDevicePage />
        </Member>
      ),
    },
    {
      path: "/dashboard",
      component: (props: { children?: JSX.Element }) => {
        void DashboardLayout.preload().catch(() => undefined);
        const pathname = useLocation().pathname;
        if (pathname.startsWith("/dashboard/chat/")) void ChatPage.preload().catch(() => undefined);
        else if (pathname === "/dashboard/add") void AddFriendPage.preload().catch(() => undefined);
        else if (pathname === "/dashboard/requests")
          void RequestsPage.preload().catch(() => undefined);
        else void RecentChatsPage.preload().catch(() => undefined);
        return (
          <Member>
            <DashboardLayout>{props.children}</DashboardLayout>
          </Member>
        );
      },
      children: [
        { path: "/", component: RecentChatsPage },
        { path: "/add", component: AddFriendPage },
        { path: "/requests", component: RequestsPage },
        defineRoute({
          path: "/chat/:chatId",
          component: (props) => <ChatPage chatId={props.params.chatId} />,
        }),
      ],
    },
    {
      path: "*404",
      component: () => (
        <div class="flex min-h-dvh flex-col">
          <NotFound />
        </div>
      ),
    },
  ],
});

export const Root = () => <Router>{(props) => <App>{props.children}</App>}</Router>;
