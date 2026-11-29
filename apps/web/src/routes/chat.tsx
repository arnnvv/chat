import type { SafeUser } from "@chat/core/types";
import { useChat } from "@/chat";
import { ChatInterface } from "@/components/ChatInterface";
import { ChatLoading } from "./chat-loading";
import { NotFound } from "./not-found";

export function ChatPage({ chatId, user }: { chatId: string; user: SafeUser }) {
  const { friends, loaded } = useChat();
  const ids = chatId.split("--").map(Number);
  const friend = ids.includes(user.id)
    ? friends.find(({ id }) => id !== user.id && ids.includes(id))
    : undefined;
  if (friend) {
    return (
      <ChatInterface key={friend.id} chatPartner={friend} sessionUser={user} />
    );
  }
  return loaded ? <NotFound /> : <ChatLoading />;
}
