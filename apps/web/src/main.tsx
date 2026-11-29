import type { SafeUser } from "@chat/core/types";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  redirect,
} from "@tanstack/react-router";
import { type ReactNode, StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { hasResetFor } from "@/actions";
import { clearUnseen } from "@/chat";
import { LoginFormSkeleton } from "@/components/auth/LoginFormSkeleton";
import { SignupFormSkeleton } from "@/components/auth/SignupFormSkeleton";
import { Navbar } from "@/components/Navbar";
import { RecentChatsPage } from "@/components/RecentChats";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { Spinner } from "@/components/ui/spinner";
import { AddFriendPage } from "@/routes/add";
import { ChatPage } from "@/routes/chat";
import { DashboardLayout } from "@/routes/dashboard-layout";
import { EmailVerificationPage } from "@/routes/email-verification";
import { ForgotPasswordPage } from "@/routes/forgot-password";
import { ForgotOTPPage } from "@/routes/forgot2";
import { GetUsernamePage } from "@/routes/get-username";
import { LoginPage } from "@/routes/login";
import { NewPasswordPage } from "@/routes/new-password";
import { NotFound } from "@/routes/not-found";
import { RequestsPage } from "@/routes/requests";
import { SetupDevicePage } from "@/routes/setup-device";
import { SignupPage } from "@/routes/signup";
import { currentUser, useUser } from "@/session";
import "@/styles.css";

// These guards only decide what to show. The API checks every request itself.

const isTemporaryName = ({ username }: SafeUser) =>
  username.startsWith("google-") || username.startsWith("github-");

const go = (to: string) => redirect({ href: to, replace: true });

const guestsOnly = async (to: string) => {
  if (await currentUser()) throw go(to);
};

async function member(): Promise<SafeUser> {
  const user = await currentUser();
  if (!user) throw go("/login");
  if (!user.verified) throw go("/email-verification");
  return user;
}

function Title({ text, children }: { text: string; children: ReactNode }) {
  useEffect(() => {
    document.title = text;
    return () => {
      document.title = "CHAT";
    };
  }, [text]);
  return children;
}

const rootRoute = createRootRoute({
  loader: currentUser,
  component: Root,
  notFoundComponent: NotFound,
});

function Root() {
  return (
    <>
      <Navbar user={useUser()} />
      <Outlet />
      <Toaster richColors={true} />
    </>
  );
}

const getParentRoute = () => rootRoute;

const index = createRoute({
  getParentRoute,
  path: "/",
  beforeLoad: async () => {
    const user = await member();
    throw go(isTemporaryName(user) ? "/get-username" : "/dashboard");
  },
});

const AuthSkeleton = ({ children }: { children: ReactNode }) => (
  <div className="flex items-center justify-center min-h-screen bg-gray-100 p-4">
    {children}
  </div>
);

const login = createRoute({
  getParentRoute,
  path: "/login",
  beforeLoad: () => guestsOnly("/dashboard"),
  pendingComponent: () => (
    <AuthSkeleton>
      <LoginFormSkeleton />
    </AuthSkeleton>
  ),
  component: LoginPage,
});
const signup = createRoute({
  getParentRoute,
  path: "/signup",
  beforeLoad: () => guestsOnly("/dashboard"),
  pendingComponent: () => (
    <AuthSkeleton>
      <SignupFormSkeleton />
    </AuthSkeleton>
  ),
  component: SignupPage,
});
const forgotPassword = createRoute({
  getParentRoute,
  path: "/forgot-password",
  beforeLoad: () => guestsOnly("/"),
  component: ForgotPasswordPage,
});
const forgot2 = createRoute({
  getParentRoute,
  path: "/forgot2/$email",
  beforeLoad: () => guestsOnly("/"),
  component: () => <ForgotOTPPage email={forgot2.useParams().email} />,
});
const newPassword = createRoute({
  getParentRoute,
  path: "/new-password/$email",
  beforeLoad: async ({ params }) => {
    await guestsOnly("/");
    if (!hasResetFor(params.email)) throw go("/forgot-password");
  },
  component: () => <NewPasswordPage email={newPassword.useParams().email} />,
});
const emailVerification = createRoute({
  getParentRoute,
  path: "/email-verification",
  loader: async () => {
    const user = await currentUser();
    if (!user) throw go("/signup");
    if (user.verified) throw go("/");
    return user;
  },
  component: () => (
    <EmailVerificationPage email={emailVerification.useLoaderData().email} />
  ),
});
const getUsername = createRoute({
  getParentRoute,
  path: "/get-username",
  beforeLoad: async () => {
    if (!isTemporaryName(await member())) throw go("/");
  },
  component: GetUsernamePage,
});
const setupDevice = createRoute({
  getParentRoute,
  path: "/setup-device",
  loader: member,
  component: () => <SetupDevicePage user={setupDevice.useLoaderData()} />,
});

const dashboard = createRoute({
  getParentRoute,
  path: "/dashboard",
  loader: member,
  component: Dashboard,
});

function Dashboard() {
  return (
    <Title text="Dashboard">
      <DashboardLayout user={dashboard.useLoaderData()}>
        <Outlet />
      </DashboardLayout>
    </Title>
  );
}

const recent = createRoute({
  getParentRoute: () => dashboard,
  path: "/",
  component: () => <RecentChatsPage user={dashboard.useLoaderData()} />,
});
const add = createRoute({
  getParentRoute: () => dashboard,
  path: "add",
  component: () => (
    <Title text="Add friend">
      <AddFriendPage />
    </Title>
  ),
});
const requests = createRoute({
  getParentRoute: () => dashboard,
  path: "requests",
  component: RequestsPage,
});
const chat = createRoute({
  getParentRoute: () => dashboard,
  path: "chat/$chatId",
  component: () => (
    <ChatPage
      chatId={chat.useParams().chatId}
      user={dashboard.useLoaderData()}
    />
  ),
});

const router = createRouter({
  routeTree: rootRoute.addChildren([
    index,
    login,
    signup,
    forgotPassword,
    forgot2,
    newPassword,
    emailVerification,
    getUsername,
    setupDevice,
    dashboard.addChildren([recent, add, requests, chat]),
  ]),
  defaultPendingComponent: Spinner,
  defaultErrorComponent: ({ error, reset }) => (
    <div className="flex flex-col gap-4 min-h-screen items-center justify-center">
      <p>{error instanceof Error ? error.message : "Something broke."}</p>
      <Button
        onClick={() => {
          reset();
          void router.invalidate();
        }}
      >
        Try again
      </Button>
    </div>
  ),
});
router.subscribe("onResolved", clearUnseen);

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const element = document.getElementById("root");
if (element) {
  createRoot(element).render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}
