import type { SafeUser } from "@chat/core/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export function UserProfileSection({ user }: { user: SafeUser }) {
  return (
    <div className="flex flex-1 items-center gap-x-4 px-6 py-3 text-sm font-semibold leading-6 text-gray-900">
      <div className="relative h-8 w-8 bg-gray-50">
        <Avatar>
          <AvatarImage src={user.picture || ""} alt="@shadcn" />
          <AvatarFallback>
            {user.username ? user.username[0] : user.email[0]}
          </AvatarFallback>
        </Avatar>
      </div>
      <span className="sr-only">Your profile</span>
      <div className="flex flex-col">
        <span aria-hidden="true">{user.username}</span>
        <span className="text-xs text-zinc-400" aria-hidden="true">
          {user.email}
        </span>
      </div>
    </div>
  );
}
