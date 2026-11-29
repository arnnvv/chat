import type { SafeUser } from "@chat/core/types";
import { LogOut, Upload } from "lucide-react";

import { signOutAction, uploadFile } from "@/actions";
import { FileInput } from "@/components/FileInput";
import { SignOutFormComponent } from "@/components/SignOutForm";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UploadFormComponent } from "@/components/UploadFormComponent";

export function UserProfileDropdown({ user }: { user: SafeUser }) {
  const text: string = !user.picture ? "Upload Image" : "Change Image";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Avatar className="cursor-pointer">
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
            <label
              htmlFor="upload-button"
              className="block w-full cursor-pointer rounded-md p-2 transition-colors hover:bg-secondary"
            >
              <div className="flex items-center">
                <Upload className="mr-2 h-4 w-4" />
                <span>{text}</span>
              </div>
              <FileInput />
            </label>
          </UploadFormComponent>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <SignOutFormComponent action={signOutAction}>
            <Button variant="ghost" className="w-full justify-start">
              <LogOut className="mr-2 h-4 w-4" />
              <span>Log out</span>
            </Button>
          </SignOutFormComponent>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
