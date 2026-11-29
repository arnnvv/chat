import { queueMessage } from "@chat/core/engine";
import type { Friend } from "@chat/core/types";
import {
  type ChangeEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import ReactTextareaAutosize from "react-textarea-autosize";
import { toast } from "sonner";
import { sync, takeReturned, useChat } from "@/chat";
import { Button } from "@/components/ui/button";

export const ChatInput = ({
  receiver,
  sessionId,
  onSent,
}: {
  onSent: () => void;
  receiver: Friend;
  sessionId: number;
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [input, setInput] = useState<string>("");
  const [waiting, setWaiting] = useState(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const refused = useChat().returned[receiver.id];
  useEffect(() => {
    const text = refused === undefined ? undefined : takeReturned(receiver.id);
    if (text !== undefined) {
      setInput((current) => (current ? `${text}\n${current}` : text));
    }
  }, [receiver.id, refused]);

  const sendMessage = async () => {
    const trimmedInput = input.trim();
    if (!trimmedInput) {
      toast.error("Cannot send an empty message.");
      return;
    }

    setInput("");
    setWaiting((count) => count + 1);
    // One at a time, so messages are stored in the order they were typed.
    const turn = queue.current.then(() =>
      queueMessage(receiver, sessionId, trimmedInput),
    );
    queue.current = turn.catch(() => undefined);

    try {
      await turn;
      // Stored on this device now. Sending it goes on in the background.
      void sync().then(onSent);
    } catch (e) {
      const errorMessage =
        e instanceof Error ? e.message : "An unknown error occurred.";
      toast.error(`Failed to send message: ${errorMessage}`, {
        id: "message-error",
      });
      setInput((current) =>
        current ? `${trimmedInput}\n${current}` : trimmedInput,
      );
    } finally {
      setWaiting((count) => count - 1);
      textareaRef.current?.focus();
    }
  };

  return (
    <div className="border-t border-gray-200 px-4 pt-4 mb-2 sm:mb-0">
      <div className="relative flex-1 overflow-hidden rounded-lg shadow-sm ring-1 ring-inset ring-gray-300 focus-within:ring-2 focus-within:ring-cyan-400">
        <ReactTextareaAutosize
          ref={textareaRef}
          onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          rows={1}
          value={input}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
            setInput(e.target.value)
          }
          placeholder={`Message ${receiver.username}`}
          className="block w-full resize-none border-0 bg-transparent text-gray-900 placeholder:text-gray-400 focus:ring-0 sm:py-1.5 sm:text-sm sm:leading-6"
        />

        <div
          onClick={() => textareaRef.current?.focus()}
          className="py-2"
          aria-hidden="true"
        >
          <div className="py-px">
            <div className="h-9" />
          </div>
        </div>

        <div className="absolute right-0 bottom-0 flex justify-between py-2 pl-3 pr-2">
          <div className="flex-shrin-0">
            <Button isLoading={waiting > 0} onClick={sendMessage} type="button">
              Send
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
