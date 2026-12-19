import { useContext } from "solid-js";

import { UserProfileDropdown } from "@/components/UserProfileDropdown";
import { Avatar } from "@/components/ui/avatar";
import { initial } from "@/lib/utils";
import { MemberContext } from "@/session";

export function UserProfileSection() {
  const user = useContext(MemberContext);
  return (
    <UserProfileDropdown user={user()}>
      <div class="flex items-center gap-3 px-2 py-1 text-sm">
        <Avatar class="h-8 w-8" src={user().picture || ""} alt="@shadcn">
          {initial(user())}
        </Avatar>
        <span class="sr-only">Your profile</span>
        <div class="flex min-w-0 flex-col">
          <span class="truncate font-medium" aria-hidden="true">
            {user().username}
          </span>
          <span
            class="truncate text-xs text-muted-foreground"
            aria-hidden="true"
          >
            {user().email}
          </span>
        </div>
      </div>
    </UserProfileDropdown>
  );
}
