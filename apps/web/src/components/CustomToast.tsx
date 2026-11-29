import { toast } from "solid-sonner";

import { Avatar } from "@/components/ui/avatar";

export const CustomToast = (props: {
  id: string | number;
  href: string;
  senderName: string;
  senderMessage: string;
  image: string | null;
}) => (
  <div class="ring-opacity-5 animate-leave pointer-events-auto z-50 flex w-full max-w-md items-center rounded-lg bg-white shadow-lg ring-1">
    <a
      href={props.href}
      onClick={() => toast.dismiss(props.id)}
      // The toast would capture the pointer, to be swiped, and take the click.
      onPointerDown={(event) => event.stopPropagation()}
      class="grow p-4"
    >
      <div class="flex items-center space-x-3">
        <div class="shrink-0">
          <Avatar class="h-10 w-10" src={props.image || ""} alt={`Avatar of ${props.senderName}`}>
            {props.senderName.slice(0, 2).toUpperCase()}
          </Avatar>
        </div>
        <div class="min-w-0 grow">
          <p class="truncate text-sm font-medium text-gray-900">{props.senderName}</p>
          <p class="truncate text-sm text-gray-500">{props.senderMessage}</p>
        </div>
      </div>
    </a>
    <div class="shrink-0 border-l border-gray-200">
      <button
        type="button"
        onMouseDown={() => toast.dismiss(props.id)}
        class="h-full px-4 py-2 text-sm font-medium text-cyan-400 hover:text-cyan-500 focus:ring-2 focus:ring-cyan-400 focus:outline-none"
      >
        Close
      </button>
    </div>
  </div>
);
