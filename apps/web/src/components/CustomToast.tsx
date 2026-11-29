import { toast } from "solid-sonner";

import { Avatar } from "@/components/ui/avatar";

export const CustomToast = (props: {
  id: string | number;
  href: string;
  senderName: string;
  senderMessage: string;
  image: string | null;
}) => (
  <div class="toast-card">
    <a
      href={props.href}
      onClick={() => toast.dismiss(props.id)}
      // The toast would capture the pointer, to be swiped, and take the click.
      onPointerDown={(event) => event.stopPropagation()}
      class="toast-link"
    >
      <div class="toast-content">
        <div class="toast-avatar">
          <Avatar class="avatar-md" src={props.image || ""} alt={`Avatar of ${props.senderName}`}>
            {props.senderName.slice(0, 2).toUpperCase()}
          </Avatar>
        </div>
        <div class="toast-text">
          <p class="toast-sender">{props.senderName}</p>
          <p class="toast-message">{props.senderMessage}</p>
        </div>
      </div>
    </a>
    <div class="toast-aside">
      <button type="button" onMouseDown={() => toast.dismiss(props.id)} class="toast-close">
        Close
      </button>
    </div>
  </div>
);
