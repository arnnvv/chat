import { Show } from "solid-js";

import { UserProfileDropdown } from "@/components/UserProfileDropdown";
import { shownUser } from "@/session";

export function Navbar() {
  return (
    <nav class="navbar">
      <div class="navbar-content">
        <Show when={shownUser()}>{(user) => <UserProfileDropdown user={user()} />}</Show>
      </div>
    </nav>
  );
}
