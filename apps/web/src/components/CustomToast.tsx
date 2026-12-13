import { toast } from "solid-sonner";

import { Avatar } from "@/components/ui/avatar";

export const CustomToast = (props: {
  id: string | number;
  href: string;
  senderName: string;
  senderMessage: string;
  image: string | null;
}) => (
  <div class="animate-leave pointer-events-auto z-50 flex w-full max-w-md items-center rounded-lg border bg-card text-card-foreground shadow-lg">
    <a
      href={props.href}
      onClick={() => toast.dismiss(props.id)}
      // The toast would capture the pointer, to be swiped, and take the click.
      onPointerDown={(event) => event.stopPropagation()}
      class="min-w-0 grow rounded-l-lg p-3 -outline-offset-2"
    >
      <div class="flex items-center space-x-3">
        <div class="shrink-0">
          <Avatar
            class="h-9 w-9 text-sm"
            src={props.image || ""}
            alt={`Avatar of ${props.senderName}`}
          >
            {props.senderName.slice(0, 2).toUpperCase()}
          </Avatar>
        </div>
        <div class="min-w-0 grow">
          <p class="truncate text-sm font-medium">{props.senderName}</p>
          <p class="truncate text-sm text-muted-foreground">{props.senderMessage}</p>
        </div>
      </div>
    </a>
    <div class="flex shrink-0 self-stretch border-l">
      <button
        type="button"
        onMouseDown={() => toast.dismiss(props.id)}
        class="rounded-r-lg px-4 text-sm font-medium text-muted-foreground -outline-offset-2 hover:bg-accent hover:text-foreground"
      >
        Close
      </button>
    </div>
  </div>
);
