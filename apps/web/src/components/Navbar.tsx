import type { SafeUser } from "@chat/core/types";

import { UserProfileDropdown } from "@/components/UserProfileDropdown";

export function Navbar({ user }: { user: SafeUser | null }) {
  return (
    <nav className="fixed top-0 left-0 right-0 z-50 bg-white shadow-sm">
      <div className="pr-4 py-3 flex justify-end items-center">
        {user && <UserProfileDropdown user={user} />}
      </div>
    </nav>
  );
}
