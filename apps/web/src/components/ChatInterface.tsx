import { deviceDirectory } from "@chat/core/engine";
import { loadTrustContext, type TrustContext, trustStateFor } from "@chat/core/trust-store";
import type { ChatDevices, Friend } from "@chat/core/types";
import { createEffect, createMemo, createSignal, onSettled, Show, useContext } from "solid-js";

import { chat, retryUnreadable } from "@/chat";
import { ChatInput } from "@/components/ChatInput";
import { DeviceVerificationModal } from "@/components/DeviceVerificationModal";
import { MessagesComp } from "@/components/MessagesComp";
import { Avatar } from "@/components/ui/avatar";
import { ShieldAlert, ShieldCheck } from "@/components/ui/icons";
import { initial } from "@/lib/utils";
import { MemberContext } from "@/session";

interface Security {
  devices: ChatDevices;
  devicesLoaded: boolean;
  trust: TrustContext | null;
}

/** One conversation. Made anew for each friend. */
export function ChatInterface(props: { friend: Friend }) {
  const member = useContext(MemberContext);
  const [security, setSecurity] = createSignal<Security>({
    devices: { own: [], contact: [] },
    devicesLoaded: false,
    trust: null,
  });
  const [isReviewing, setIsReviewing] = createSignal(false);

  const refreshTrustOf = async (contactId: number, isFresh = false) => {
    const [devices, trust] = await Promise.all([
      (isFresh ? deviceDirectory.refresh(contactId) : deviceDirectory.get(contactId)).catch(
        () => null,
      ),
      loadTrustContext(),
    ]);
    setSecurity((current) => ({
      devices: devices ?? current.devices,
      devicesLoaded: current.devicesLoaded || devices !== null,
      trust,
    }));
  };

  const refreshTrust = () => refreshTrustOf(props.friend.id);

  // Pick up devices added since the page loaded.
  createEffect(
    () => ({ id: props.friend.id, revision: chat.revision, retries: chat.retries }),
    ({ id }) => {
      void refreshTrustOf(id);
    },
  );
  onSettled(() => {
    window.addEventListener("focus", refreshTrust);
    return () => window.removeEventListener("focus", refreshTrust);
  });

  const contactStates = createMemo(() => {
    const { devices, trust } = security();
    return trust
      ? devices.contact
          .map((device) => trustStateFor(device, trust))
          .filter((state) => state !== "unsupported")
      : [];
  });
  const ownStates = createMemo(() => {
    const { devices, trust } = security();
    return trust ? devices.own.map((device) => trustStateFor(device, trust)) : [];
  });
  const isVerified = createMemo(
    () => contactStates().length > 0 && contactStates().every((state) => state === "verified"),
  );
  const wasSeenBefore = createMemo(() => {
    const { trust } = security();
    const id = props.friend.id;
    return (
      trust !== null &&
      (trust.passkeys.has(id) || Array.from(trust.pins.values()).some((pin) => pin.userId === id))
    );
  });

  const notice = createMemo((): { text: string; urgent: boolean } | null => {
    const name = props.friend.username;
    if (security().trust && security().devicesLoaded && contactStates().length === 0) {
      return {
        text: `${name} hasn't set up a device yet. You can message them once they log in and finish device setup.`,
        urgent: false,
      };
    }
    if (contactStates().includes("changed") || ownStates().includes("changed")) {
      return {
        text: "Security keys in this chat changed. Sending may be blocked until you review them.",
        urgent: true,
      };
    }
    if (wasSeenBefore() && contactStates().includes("new")) {
      return {
        text: `${name} added a device you haven't approved. It won't get your messages until you review it.`,
        urgent: true,
      };
    }
    if (ownStates().includes("new")) {
      return {
        text: "Your account has another device that won't get copies of your messages until you approve it.",
        urgent: false,
      };
    }
    return null;
  });

  const handleVerified = async () => {
    setIsReviewing(false);
    await refreshTrust();
    retryUnreadable();
  };

  const openSecurity = async () => {
    // What is about to be compared or trusted must not be an earlier answer.
    await refreshTrustOf(props.friend.id, true);
    setIsReviewing(true);
  };

  return (
    <div class="flex h-full max-h-[calc(100vh-6rem)] flex-1 flex-col justify-between">
      <Show when={isReviewing() && security().trust}>
        {(trust) => (
          <DeviceVerificationModal
            devices={security().devices}
            friend={props.friend}
            trust={trust()}
            onClose={() => setIsReviewing(false)}
            onVerified={() => void handleVerified()}
            onOwnDeviceApproved={() => void refreshTrust()}
          />
        )}
      </Show>

      <div class="flex justify-between border-b-2 border-gray-200 py-3 sm:items-center">
        <div class="relative flex items-center space-x-4">
          <div class="relative">
            <div class="relative h-8 w-8 sm:h-12 sm:w-12">
              <Avatar src={props.friend.picture || ""}>{initial(props.friend)}</Avatar>
            </div>
          </div>
          <div class="flex flex-col leading-tight">
            <div class="flex items-center text-xl">
              <span class="mr-3 font-semibold text-gray-700">{props.friend.username}</span>
            </div>
            <span class="text-sm text-gray-600">{props.friend.email}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={openSecurity}
          disabled={contactStates().length === 0}
          class="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 disabled:opacity-50"
        >
          <Show when={isVerified()} fallback={<ShieldAlert class="h-4 w-4" />}>
            <ShieldCheck class="h-4 w-4 text-green-600" />
          </Show>
          {isVerified() ? "Verified" : "Security"}
        </button>
      </div>

      <Show when={notice()}>
        {(current) => (
          <div
            class={[
              "border-l-4 p-3 text-sm",
              current().urgent
                ? "border-red-500 bg-red-100 text-red-700"
                : "border-gray-400 bg-gray-100 text-gray-700",
            ]}
            role={current().urgent ? "alert" : "status"}
          >
            {current().text}
            <Show when={contactStates().length > 0}>
              <button type="button" onClick={openSecurity} class="ml-1 font-bold underline">
                Review
              </button>
            </Show>
          </div>
        )}
      </Show>

      <MessagesComp friend={props.friend} sessionUser={member()} />
      <ChatInput
        receiver={props.friend}
        sessionId={member().id}
        onSent={() => void refreshTrust()}
      />
    </div>
  );
}
