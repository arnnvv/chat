import type { JSX } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

const ToastContent = ({
  senderName,
  senderMessage,
  image,
}: {
  senderName: string;
  senderMessage: string;
  image: string | null;
}) => (
  <div className="toast-content">
    <div className="toast-avatar">
      <Avatar className="avatar-md">
        <AvatarImage src={image || ""} alt={`Avatar of ${senderName}`} />
        <AvatarFallback>{senderName.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
    </div>
    <div className="toast-text">
      <p className="toast-sender">{senderName}</p>
      <p className="toast-message">{senderMessage}</p>
    </div>
  </div>
);

export const CustomToast = ({
  t,
  href,
  senderName,
  senderMessage,
  image,
}: {
  t: {
    id: string | number;
    visible: boolean;
  };
  href: string;
  senderName: string;
  senderMessage: string;
  image: string | null;
}) => (
  <div className="toast-card">
    <a
      onClick={(): string | number => toast.dismiss(t.id)}
      href={href}
      className="toast-link"
    >
      <ToastContent
        senderName={senderName}
        senderMessage={senderMessage}
        image={image}
      />
    </a>
    <div className="toast-aside">
      <button
        type="button"
        onMouseDown={(): string | number => toast.dismiss(t.id)}
        className="toast-close"
      >
        Close
      </button>
    </div>
  </div>
);
