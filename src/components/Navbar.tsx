import type { JSX } from "react";
import { Suspense } from "react";
import {
  UserProfileDropdown,
  UserProfileDropdownSkeleton,
} from "./UserProfileDropdown";

export function Navbar() {
  return (
    <nav className="navbar">
      <div className="navbar-content">
        <Suspense fallback={<UserProfileDropdownSkeleton />}>
          <UserProfileDropdown />
        </Suspense>
      </div>
    </nav>
  );
}
