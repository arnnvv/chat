import { Show } from "solid-js";

import { UserProfileDropdown } from "@/components/UserProfileDropdown";
import { shownUser } from "@/session";

export function Navbar() {
  return (
    <nav class="fixed top-0 right-0 left-0 z-50 bg-white shadow-sm">
      <div class="flex items-center justify-end py-3 pr-4">
        <Show when={shownUser()}>{(user) => <UserProfileDropdown user={user()} />}</Show>
      </div>
    </nav>
  );
}
