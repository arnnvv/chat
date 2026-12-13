import { Show } from "solid-js";

import { UserProfileDropdown } from "@/components/UserProfileDropdown";
import { shownUser } from "@/session";

export function Navbar() {
  return (
    <nav class="pointer-events-none fixed top-0 right-0 left-0 z-40">
      <div class="flex h-12 items-center justify-end px-4 *:pointer-events-auto md:h-14">
        <Show when={shownUser()}>{(user) => <UserProfileDropdown user={user()} />}</Show>
      </div>
    </nav>
  );
}
