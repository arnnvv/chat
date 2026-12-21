import { createMemo, Show, useContext } from "solid-js";

import { chat } from "@/chat";
import { ChatInterface } from "@/components/ChatInterface";
import { ChatLoading } from "@/routes/chat-loading";
import { NotFound } from "@/routes/not-found";
import { MemberContext } from "@/session";

export function ChatPage(props: { chatId: string }) {
  const member = useContext(MemberContext);
  const contactId = createMemo(() => {
    const ids = props.chatId.split("--").map(Number);
    return ids.includes(member().id) ? ids.find((id) => id !== member().id) : undefined;
  });
  const friend = createMemo(() => chat.friends.find(({ id }) => id === contactId()));

  return (
    <Show
      // Keyed by person, so each conversation starts from its own state.
      when={friend()?.id}
      keyed
      fallback={
        <Show when={chat.friendsLoaded} fallback={<ChatLoading />}>
          <NotFound />
        </Show>
      }
    >
      <Show when={friend()}>{(current) => <ChatInterface friend={current()} />}</Show>
    </Show>
  );
}
