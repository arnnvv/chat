import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Link } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const ToastContent = ({
  senderName,
  senderMessage,
  image,
}: {
  senderName: string;
  senderMessage: string;
  image: string | null;
}) => (
  <div className="flex items-center space-x-3">
    <div className="flex-shrink-0">
      <Avatar className="h-10 w-10">
        <AvatarImage src={image || ""} alt={`Avatar of ${senderName}`} />
        <AvatarFallback>{senderName.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
    </div>
    <div className="min-w-0 flex-grow">
      <p className="truncate text-sm font-medium text-gray-900">{senderName}</p>
      <p className="truncate text-sm text-gray-500">{senderMessage}</p>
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
    visible?: boolean;
  };
  href: string;
  senderName: string;
  senderMessage: string;
  image: string | null;
}) => (
  <div
    className={cn(
      "ring-opacity-5 pointer-events-auto z-50 flex w-full max-w-md items-center rounded-lg bg-white shadow-lg ring-1",
      { "animate-enter": t.visible, "animate-leave": !t.visible },
    )}
  >
    <Link
      onClick={() => {
        toast.dismiss(t.id);
      }}
      href={href}
      className="flex-grow p-4"
    >
      <ToastContent senderName={senderName} senderMessage={senderMessage} image={image} />
    </Link>
    <div className="flex-shrink-0 border-l border-gray-200">
      <button
        type="button"
        onMouseDown={(): string | number => toast.dismiss(t.id)}
        className="h-full px-4 py-2 text-sm font-medium text-cyan-400 hover:text-cyan-500 focus:ring-2 focus:ring-cyan-400 focus:outline-none"
      >
        Close
      </button>
    </div>
  </div>
);
