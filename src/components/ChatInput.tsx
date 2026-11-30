"use client";

import {
  type ChangeEvent,
  type JSX,
  type KeyboardEvent,
  type Ref,
  type RefObject,
  useRef,
  useState,
} from "react";
import ReactTextareaAutosize from "react-textarea-autosize";
import { toast } from "sonner";
import { sendMessageAction } from "@/actions";
import { Button } from "@/components/ui/button";
import {
  cachePlaintextForMessage,
  encodePlaintext,
  encryptForTrustedDevice,
  resolveMessageTargets,
} from "@/lib/crypto/client";
import { sessionStore } from "@/lib/crypto/session-store";
import type { RatchetRecipientPayload } from "@/lib/crypto/wire-format";
import { cryptoStore } from "@/lib/crypto-store";
import type { Message } from "@/lib/db/schema";
import type { UserWithDevices } from "@/lib/getFriends";

interface PendingSentMessageEventDetail {
  message: Message;
  plaintext: string;
}

function emitPendingSentMessage(detail: PendingSentMessageEventDetail) {
  window.dispatchEvent(
    new CustomEvent<PendingSentMessageEventDetail>("chat:message-sent", {
      detail,
    }),
  );
}

export const ChatInput = ({
  receiver,
  onSent,
}: {
  onSent: () => void;
  receiver: UserWithDevices;
}) => {
  const textareaRef: RefObject<HTMLTextAreaElement | null> =
    useRef<HTMLTextAreaElement | null>(null);

  const [input, setInput] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const sendMessage = async () => {
    const trimmedInput = input.trim();
    if (!trimmedInput) {
      toast.error("Cannot send an empty message.");
      return;
    }

    setIsLoading(true);

    try {
      const senderDeviceIdValue = await cryptoStore.getDeviceId();
      if (!senderDeviceIdValue) {
        throw new Error(
          "This device is not registered for encrypted messaging.",
        );
      }

      const senderDeviceId = Number.parseInt(senderDeviceIdValue, 10);
      if (!Number.isInteger(senderDeviceId)) {
        throw new Error("Stored device ID is invalid.");
      }

      const identityKeys = await sessionStore.getIdentityKeys();
      if (!identityKeys) {
        throw new Error(
          "Your Signal key bundle is not available on this device. Set the device up again.",
        );
      }

      const targets = await resolveMessageTargets(receiver);
      const plaintext = encodePlaintext(trimmedInput);
      const results = await Promise.allSettled(
        targets.map((device) => encryptForTrustedDevice(device, plaintext)),
      );

      const recipients: Record<number, RatchetRecipientPayload> = {};
      let deliveredToRecipient = false;
      let failedDevices = 0;
      results.forEach((result, index) => {
        const target = targets[index];
        if (result.status === "fulfilled") {
          recipients[target.deviceId] = result.value;
          if (target.userId === receiver.id) {
            deliveredToRecipient = true;
          }
        } else {
          failedDevices += 1;
        }
      });

      if (!deliveredToRecipient) {
        const firstError = results.find(
          (result): result is PromiseRejectedResult =>
            result.status === "rejected",
        );
        throw firstError?.reason instanceof Error
          ? firstError.reason
          : new Error("Could not encrypt for any device.");
      }

      if (failedDevices > 0) {
        toast.warning(
          `Message could not be encrypted for ${failedDevices} device(s).`,
        );
      }

      const response = await sendMessageAction({
        senderDeviceId,
        receiverId: receiver.id,
        payload: {
          v: 2,
          senderDeviceId,
          recipients,
        },
      });

      if (!response || response.error) {
        throw new Error(response?.error ?? "Failed to send message.");
      }

      if (!response.sentMessage) {
        throw new Error("The server did not return the stored message.");
      }

      await cachePlaintextForMessage(response.sentMessage.id, trimmedInput);
      emitPendingSentMessage({
        message: response.sentMessage,
        plaintext: trimmedInput,
      });

      onSent();
      setInput("");
      textareaRef.current?.focus();
    } catch (e) {
      const errorMessage =
        e instanceof Error ? e.message : "An unknown error occurred.";
      toast.error(`Failed to send message: ${errorMessage}`, {
        id: "message-error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="border-t border-gray-200 px-4 pt-4 mb-2 sm:mb-0">
      <div className="relative flex-1 overflow-hidden rounded-lg shadow-sm ring-1 ring-inset ring-gray-300 focus-within:ring-2 focus-within:ring-cyan-400">
        <ReactTextareaAutosize
          ref={textareaRef as Ref<HTMLTextAreaElement>}
          onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendMessage();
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
            <Button isLoading={isLoading} onClick={sendMessage} type="submit">
              Send
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
