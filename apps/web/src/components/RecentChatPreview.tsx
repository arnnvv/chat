import { decryptConversationMessage } from "@chat/core/engine";
import type { Friend, Message, SafeUser } from "@chat/core/types";
import { Lock } from "lucide-react";
import { type JSX, useEffect, useState } from "react";
import { useChat } from "@/chat";

export const RecentChatPreview = ({
  lastMessage,
  sessionUser,
  friend,
}: {
  lastMessage: Message | null;
  sessionUser: SafeUser;
  friend: Friend;
}) => {
  const { revision } = useChat();
  const [previewText, setPreviewText] = useState<string | JSX.Element>(
    "Loading message...",
  );

  useEffect(() => {
    let cancelled = false;

    const decryptPreview = async () => {
      if (!lastMessage) {
        setPreviewText("No messages yet.");
        return;
      }
      // Not before the first sync: this must not decrypt out of order.
      if (revision === 0) {
        return;
      }

      try {
        const { plaintext } = await decryptConversationMessage({
          message: lastMessage,
          currentUserId: sessionUser.id,
          contactId: friend.id,
        });

        if (!cancelled) {
          setPreviewText(plaintext);
        }
      } catch {
        if (!cancelled) {
          setPreviewText(
            <span className="flex items-center gap-1 text-gray-500 italic">
              <Lock className="w-4 h-4" />
              Encrypted Message
            </span>,
          );
        }
      }
    };

    void decryptPreview();

    return () => {
      cancelled = true;
    };
  }, [friend.id, lastMessage, revision, sessionUser.id]);

  const isFromSelf = lastMessage?.senderId === sessionUser.id;

  return (
    <div>
      <h4 className="text-lg font-semibold">{friend.username}</h4>
      <p className="mt-1 max-w-md truncate">
        <span className="text-zinc-400">{isFromSelf ? "You: " : ""}</span>
        {previewText}
      </p>
    </div>
  );
};
