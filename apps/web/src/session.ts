import { ApiError, type SafeUser } from "@chat/core/types";
import { query, revalidate } from "@solidjs/router";
import { redirect } from "@solidjs/web";
import { type Accessor, createContext, createSignal } from "solid-js";

import { api } from "@/api";

let cached: Promise<SafeUser | null> | null = null;

const [shownUser, setShownUser] = createSignal<SafeUser | null>(null);

/** For what is shown on every page. */
export { shownUser };

/** The logged-in user. Remembered until something changes who that is. */
export function currentUser(): Promise<SafeUser | null> {
  if (!cached) {
    const request: Promise<SafeUser | null> = api.me().catch((error) => {
      if (error instanceof ApiError && error.status === 401) {
        return null;
      }
      throw error;
    });
    cached = request;
    request.then(
      (user) => {
        // Unless it was forgotten while this was on its way.
        if (cached === request) setShownUser(user);
      },
      () => {
        if (cached === request) cached = null;
      },
    );
  }
  return cached;
}

const isTemporaryName = ({ username }: SafeUser) =>
  username.startsWith("google-") || username.startsWith("github-");

async function requireMember() {
  const user = await currentUser();
  if (!user) throw redirect("/login");
  if (!user.verified) throw redirect("/email-verification");
  return user;
}

// What a page needs before it is shown. These only decide what to show: the
// API checks every request itself.

export const getMember = query(requireMember, "member");

export const getHome = query(async (): Promise<true> => {
  throw redirect(isTemporaryName(await requireMember()) ? "/get-username" : "/dashboard");
}, "home");

export const getGuest = query(async (elsewhere: string): Promise<true> => {
  if (await currentUser()) throw redirect(elsewhere);
  return true;
}, "guest");

export const getUnverified = query(async () => {
  const user = await currentUser();
  if (!user) throw redirect("/signup");
  if (user.verified) throw redirect("/");
  return user;
}, "unverified");

export const getUnnamed = query(async () => {
  const user = await requireMember();
  if (!isTemporaryName(user)) throw redirect("/");
  return user;
}, "unnamed");

/** Ask again who is logged in, wherever that is being used. */
export function refreshUser() {
  cached = null;
  revalidate([getMember.key, getHome.key, getGuest.key, getUnverified.key, getUnnamed.key]);
}

/** The member whose dashboard this is. */
export const MemberContext = createContext<Accessor<SafeUser>>();
