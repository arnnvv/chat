import { queueMessage } from "@chat/core/engine";
import type { Friend } from "@chat/core/types";
import { createEffect, createSignal } from "solid-js";
import { toast } from "solid-sonner";

import { addPending, chat, removePending, sendWaiting, takeReturned } from "@/chat";

export const ChatInput = (props: { onSent: () => void; receiver: Friend; sessionId: number }) => {
  let textarea!: HTMLTextAreaElement;
  const [input, setInput] = createSignal("");
  const [pressed, setPressed] = createSignal(false);
  let queue: Promise<unknown> = Promise.resolve();
  let sending: Promise<void> | undefined;

  // Brief press animation on the send button, so Enter gives the same feedback as a click.
  const flash = () => {
    setPressed(true);
    setTimeout(() => setPressed(false), 150);
  };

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

  // Native content sizing where supported; older browsers retain the resize behavior.
  if (!CSS.supports("field-sizing", "content")) {
    createEffect(input, () => {
      textarea.style.height = "0";
      textarea.style.height = `${textarea.scrollHeight}px`;
    });
  }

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
      const flush = sendWaiting();
      if (sending !== flush) {
        sending = flush;
        void flush.then(() => props.onSent());
      }
    } catch (e) {
      removePending(id);
      const errorMessage = e instanceof Error ? e.message : "An unknown error occurred.";
      toast.error(`Failed to send message: ${errorMessage}`, { id: "message-error" });
      setInput((current) => (current ? `${trimmed}\n${current}` : trimmed));
    }
  };

  return (
    <div class="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:pb-4">
      <div class="flex items-end gap-2 rounded-lg bg-muted p-1.5 pl-3 focus-within:outline-2 focus-within:outline-ring">
        <textarea
          ref={textarea}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
              event.preventDefault();
              flash();
              void sendMessage();
            }
          }}
          rows={1}
          value={input()}
          onInput={(event) => setInput(event.currentTarget.value)}
          placeholder={`Message ${props.receiver.username}`}
          class="block [field-sizing:content] max-h-40 min-h-8 min-w-0 flex-1 resize-none self-center bg-transparent py-1 text-base leading-6 placeholder:text-muted-foreground focus:outline-none md:text-message"
        />
        <button
          type="button"
          aria-label="Send message"
          disabled={!input().trim()}
          onClick={() => {
            flash();
            void sendMessage();
          }}
          class={`flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-all duration-150 hover:opacity-90 disabled:bg-transparent disabled:text-muted-foreground/50 ${pressed() ? "scale-90 opacity-80" : "scale-100"}`}
        >
          <svg
            viewBox="0 0 24 24"
            class="size-4"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 19V5" />
            <path d="m5 12 7-7 7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
};
