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
    <div class="shrink-0 border-t px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6">
      <div class="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-input bg-card p-1.5 pl-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25">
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
          class="block max-h-40 min-h-8 min-w-0 flex-1 resize-none self-center bg-transparent py-1 text-base leading-6 placeholder:text-muted-foreground focus:outline-none md:text-message"
        />
        <Button class="shrink-0" size="sm" onClick={() => void sendMessage()} type="button">
          Send
        </Button>
      </div>
    </div>
  );
};
