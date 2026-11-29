import type { SafeUser } from "@chat/core/types";
import { useChat } from "@/chat";
import { ChatInterface } from "@/components/ChatInterface";
import { ChatLoading } from "@/routes/chat-loading";
import { NotFound } from "@/routes/not-found";

export function ChatPage({ chatId, user }: { chatId: string; user: SafeUser }) {
  const { friends, loaded } = useChat();
  const ids = new Set(chatId.split("--").map(Number));
  const friend = ids.has(user.id)
    ? friends.find(({ id }) => id !== user.id && ids.has(id))
    : undefined;
  if (friend) {
    return (
      <ChatInterface key={friend.id} chatPartner={friend} sessionUser={user} />
    );
  }
  return loaded ? <NotFound /> : <ChatLoading />;
}
