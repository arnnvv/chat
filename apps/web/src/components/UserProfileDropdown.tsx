import { sessionStore } from "@chat/core/session-store";
import type { SafeUser } from "@chat/core/types";
import { useNavigate } from "@solidjs/router";

import { type ActionResult, signOutAction, uploadFile } from "@/actions";
import { showResult } from "@/components/ActionForm";
import { Avatar } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LogOut, Upload } from "@/components/ui/icons";

const unexpected: ActionResult = { success: false, message: "An unexpected error occurred" };

export function UserProfileDropdown(props: { user: SafeUser }) {
  const navigate = useNavigate();
  let fileInput!: HTMLInputElement;

  const upload = async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    fileInput.value = "";
    const result = await uploadFile(form).catch(() => unexpected);
    showResult(result.success ? { ...result, message: "Uploaded" } : result);
  };

  const signOut = async () => {
    try {
      const result = await signOutAction();
      if (result.success) {
        await sessionStore.clearAll();
      }
      showResult(result);
      if (result.success) {
        navigate("/login");
      }
    } catch {
      showResult(unexpected);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          as={Avatar}
          class="profile-menu-trigger"
          src={props.user.picture || "/default-avatar.png"}
          alt={`${props.user.username || "User"}'s avatar`}
        >
          {props.user.username ? props.user.username.charAt(0).toUpperCase() : "U"}
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => fileInput.click()}>
            <div class="profile-menu-upload">
              <div class="profile-menu-row">
                <Upload class="icon-leading" />
                <span>{props.user.picture ? "Change Image" : "Upload Image"}</span>
              </div>
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void signOut()}>
            <div class="profile-menu-signout">
              <LogOut class="icon-leading" />
              <span>Log out</span>
            </div>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Outside the menu, which is gone by the time a file has been picked. */}
      <input
        ref={fileInput}
        id="upload-button"
        name="file"
        type="file"
        class="hidden"
        aria-label="Profile picture"
        onChange={() => void upload()}
      />
    </>
  );
}
