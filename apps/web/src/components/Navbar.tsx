import type { SafeUser } from "@chat/core/types";

import { UserProfileDropdown } from "@/components/UserProfileDropdown";

export function Navbar({ user }: { user: SafeUser | null }) {
  return (
    <nav className="fixed top-0 right-0 left-0 z-50 bg-white shadow-sm">
      <div className="flex items-center justify-end py-3 pr-4">
        {user && <UserProfileDropdown user={user} />}
      </div>
    </nav>
  );
}
