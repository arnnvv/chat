import { ApiError, type SafeUser } from "@chat/core/types";
import { useSyncExternalStore } from "react";

import { api } from "@/api";

let cached: Promise<SafeUser | null> | null = null;
let shown: SafeUser | null = null;
const listeners = new Set<() => void>();

function show(user: SafeUser | null) {
  shown = user;
  for (const listener of listeners) {
    listener();
  }
}

/** The logged-in user. Remembered until something changes who that is. */
export function currentUser(): Promise<SafeUser | null> {
  if (!cached) {
    const request: Promise<SafeUser | null> = api.me().then(
      (user) => user,
      (error) => {
        if (error instanceof ApiError && error.status === 401) {
          return null;
        }
        throw error;
      },
    );
    cached = request;
    request.then(
      (user) => {
        // Unless it was forgotten while this was on its way.
        if (cached === request) show(user);
      },
      () => {
        if (cached === request) cached = null;
      },
    );
  }
  return cached;
}

export function forgetUser() {
  cached = null;
}

/** For what is shown on every page. */
export const useUser = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shown,
  );
