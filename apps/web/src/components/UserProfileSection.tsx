import { useContext } from "solid-js";

import { Avatar } from "@/components/ui/avatar";
import { initial } from "@/lib/utils";
import { MemberContext } from "@/session";

export function UserProfileSection() {
  const user = useContext(MemberContext);
  return (
    <div class="flex flex-1 items-center gap-x-4 px-6 py-3 text-sm leading-6 font-semibold text-gray-900">
      <div class="relative h-8 w-8 bg-gray-50">
        <Avatar src={user().picture || ""} alt="@shadcn">
          {initial(user())}
        </Avatar>
      </div>
      <span class="sr-only">Your profile</span>
      <div class="flex flex-col">
        <span aria-hidden="true">{user().username}</span>
        <span class="text-xs text-zinc-400" aria-hidden="true">
          {user().email}
        </span>
      </div>
    </div>
  );
}
