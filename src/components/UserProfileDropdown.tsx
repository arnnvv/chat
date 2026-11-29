import { LogOut, Upload } from "lucide-react";
import { getCurrentSession, signOutAction, uploadFile } from "@/actions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FileInput } from "./FileInput";
import { SignOutFormComponent } from "./SignOutForm";
import { UploadFormComponent } from "./UploadFormComponent";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export async function UserProfileDropdown() {
  const { user } = await getCurrentSession();
  if (!user) return null;

  const text: string = !user.picture ? "Upload Image" : "Change Image";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Avatar className="profile-menu-trigger">
          <AvatarImage
            src={user.picture || "/default-avatar.png"}
            alt={`${user.username || "User"}'s avatar`}
          />
          <AvatarFallback>
            {user.username ? user.username.charAt(0).toUpperCase() : "U"}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <UploadFormComponent action={uploadFile}>
            <label htmlFor="upload-button" className="profile-menu-upload">
              <div className="profile-menu-row">
                <Upload className="icon-leading" />
                <span>{text}</span>
              </div>
              <FileInput />
            </label>
          </UploadFormComponent>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <SignOutFormComponent action={signOutAction}>
            <Button variant="ghost" className="profile-menu-button">
              <LogOut className="icon-leading" />
              <span>Log out</span>
            </Button>
          </SignOutFormComponent>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function UserProfileDropdownSkeleton() {
  return <div className="profile-menu-skeleton" />;
}
