import { useContext } from "solid-js";

import { Avatar } from "@/components/ui/avatar";
import { initial } from "@/lib/utils";
import { MemberContext } from "@/session";

export function UserProfileSection() {
  const user = useContext(MemberContext);
  return (
    <div class="profile">
      <div class="profile-avatar">
        <Avatar src={user().picture || ""} alt="@shadcn">
          {initial(user())}
        </Avatar>
      </div>
      <span class="sr-only">Your profile</span>
      <div class="profile-names">
        <span aria-hidden="true">{user().username}</span>
        <span class="profile-email" aria-hidden="true">
          {user().email}
        </span>
      </div>
    </div>
  );
}
