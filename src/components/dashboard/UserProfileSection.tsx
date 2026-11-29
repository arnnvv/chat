import Skeleton from "react-loading-skeleton";
import { getCurrentSession } from "@/actions";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar";

export async function UserProfileSection() {
  const { user } = await getCurrentSession();
  if (!user) return null;

  return (
    <div className="profile">
      <div className="profile-avatar">
        <Avatar>
          <AvatarImage src={user.picture || ""} alt="@shadcn" />
          <AvatarFallback>
            {user.username ? user.username[0] : user.email[0]}
          </AvatarFallback>
        </Avatar>
      </div>
      <span className="sr-only">Your profile</span>
      <div className="profile-names">
        <span aria-hidden="true">{user.username}</span>
        <span className="profile-email" aria-hidden="true">
          {user.email}
        </span>
      </div>
    </div>
  );
}

export function UserProfileSkeleton() {
  return (
    <div className="profile-skeleton">
      <Skeleton circle height={32} width={32} />
      <div className="profile-names-skeleton">
        <Skeleton height={16} width={100} />
        <Skeleton height={12} width={150} />
      </div>
    </div>
  );
}
