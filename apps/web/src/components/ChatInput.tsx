import { queueMessage } from "@chat/core/engine";
import type { Friend } from "@chat/core/types";
import { createEffect, createSignal } from "solid-js";
import { toast } from "solid-sonner";

import { addPending, chat, removePending, sendWaiting, takeReturned } from "@/chat";
import { Button } from "@/components/ui/button";

export const ChatInput = (props: { onSent: () => void; receiver: Friend; sessionId: number }) => {
  let textarea!: HTMLTextAreaElement;
  const [input, setInput] = createSignal("");
  let queue: Promise<unknown> = Promise.resolve();

  // Text the server refused goes back where it was typed.
  createEffect(
    () => ({ id: props.receiver.id, refused: chat.returned[props.receiver.id] }),
    ({ id, refused }) => {
      const text = refused === undefined ? undefined : takeReturned(id);
      if (text !== undefined) {
        setInput((current) => (current ? `${text}\n${current}` : text));
      }
    },
  );

  // As tall as its text.
  createEffect(input, () => {
    textarea.style.height = "0";
    textarea.style.height = `${textarea.scrollHeight}px`;
  });

  const sendMessage = async () => {
    const trimmed = textarea.value.trim();
    if (!trimmed) {
      toast.error("Cannot send an empty message.");
      return;
    }

    const receiver = { id: props.receiver.id, username: props.receiver.username };
    const { sessionId } = props;
    textarea.value = "";
    setInput("");
    textarea.focus();
    const id = crypto.randomUUID();
    addPending({ id, contactId: receiver.id, text: trimmed, time: Date.now() });
    // One at a time, so messages are stored in the order they were typed.
    const turn = queue.then(() => queueMessage(receiver, sessionId, trimmed, id));
    queue = turn.catch(() => undefined);

    try {
      await turn;
      // Stored on this device now. Sending it goes on in the background.
      void sendWaiting().then(() => props.onSent());
    } catch (e) {
      removePending(id);
      const errorMessage = e instanceof Error ? e.message : "An unknown error occurred.";
      toast.error(`Failed to send message: ${errorMessage}`, { id: "message-error" });
      setInput((current) => (current ? `${trimmed}\n${current}` : trimmed));
    }
  };

  return (
    <div class="mb-2 border-t border-gray-200 px-4 pt-4 sm:mb-0">
      <div class="relative flex-1 overflow-hidden rounded-lg shadow-sm ring-1 ring-gray-300 ring-inset focus-within:ring-2 focus-within:ring-cyan-400">
        <textarea
          ref={textarea}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
              event.preventDefault();
              void sendMessage();
            }
          }}
          rows={1}
          value={input()}
          onInput={(event) => setInput(event.currentTarget.value)}
          placeholder={`Message ${props.receiver.username}`}
          class="block w-full resize-none border-0 bg-transparent text-gray-900 placeholder:text-gray-400 focus:ring-0 sm:py-1.5 sm:text-sm sm:leading-6"
        />

        <div onClick={() => textarea.focus()} class="py-2" aria-hidden="true">
          <div class="py-px">
            <div class="h-9" />
          </div>
        </div>

        <div class="absolute right-0 bottom-0 flex justify-between py-2 pr-2 pl-3">
          <div class="shrink-0">
            <Button onClick={() => void sendMessage()} type="button">
              Send
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
