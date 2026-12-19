import { sessionStore } from "@chat/core/session-store";
import type { SafeUser } from "@chat/core/types";
import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";

import { type ActionResult, signOutAction, uploadFile } from "@/actions";
import { showResult } from "@/components/ActionForm";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LogOut, Upload } from "@/components/ui/icons";

const unexpected: ActionResult = { success: false, message: "An unexpected error occurred" };

export function UserProfileDropdown(props: { user: SafeUser; children: JSX.Element }) {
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
        <DropdownMenuTrigger class="w-full cursor-pointer rounded-md text-left hover:bg-muted">
          {props.children}
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => fileInput.click()}>
            <Upload class="h-4 w-4 text-muted-foreground" />
            <span>{props.user.picture ? "Change Image" : "Upload Image"}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void signOut()}>
            <LogOut class="h-4 w-4 text-muted-foreground" />
            <span>Log out</span>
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
