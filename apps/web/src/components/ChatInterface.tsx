import { deviceDirectory } from "@chat/core/engine";
import { loadTrustContext, type TrustContext, trustStateFor } from "@chat/core/trust-store";
import type { ChatDevices, Friend } from "@chat/core/types";
import {
  createEffect,
  createMemo,
  createSignal,
  lazy,
  onSettled,
  Show,
  useContext,
} from "solid-js";
import { toast } from "solid-sonner";

import { chat, retryUnreadable } from "@/chat";
import { ChatInput } from "@/components/ChatInput";
import { MessagesComp } from "@/components/MessagesComp";
import { Avatar } from "@/components/ui/avatar";
import { ShieldAlert, ShieldCheck } from "@/components/ui/icons";
import { initial } from "@/lib/utils";
import { MemberContext } from "@/session";

const DeviceVerificationModal = lazy(() => import("@/components/DeviceVerificationModal"), {
  export: "DeviceVerificationModal",
});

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
  const [isOpening, setIsOpening] = createSignal(false);
  let active = true;

  let trustRead = 0;
  const refreshTrustOf = async (contactId: number, isFresh = false) => {
    const read = ++trustRead;
    const [devices, trust] = await Promise.all([
      (isFresh ? deviceDirectory.refresh(contactId) : deviceDirectory.get(contactId)).catch(
        () => null,
      ),
      loadTrustContext(),
    ]);
    if (!active || read !== trustRead || (isFresh && devices === null)) return false;
    setSecurity((current) => ({
      devices: devices ?? current.devices,
      devicesLoaded: current.devicesLoaded || devices !== null,
      trust,
    }));
    if (isFresh) setIsReviewing(true);
    return true;
  };

  const refreshTrust = () => refreshTrustOf(props.friend.id);

  // A sync can observe trust changes made in another tab.
  createEffect(
    () => ({ id: props.friend.id, revision: chat.revision, retries: chat.retries }),
    ({ id }) => {
      void refreshTrustOf(id);
    },
  );
  onSettled(() => {
    window.addEventListener("focus", refreshTrust);
    return () => {
      trustRead += 1;
      active = false;
      window.removeEventListener("focus", refreshTrust);
    };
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

  const notice = createMemo(() => {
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
    if (isOpening()) return;
    setIsOpening(true);
    void DeviceVerificationModal.preload().catch(() => undefined);
    try {
      if (!(await refreshTrustOf(props.friend.id, true)) && active) {
        toast.error("Security information changed or could not be loaded. Try again.");
      }
    } catch {
      if (active) toast.error("Could not load security information. Try again.");
    } finally {
      if (active) setIsOpening(false);
    }
  };

  return (
    <div class="flex min-h-0 flex-1 flex-col md:h-full">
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

      <div class="flex h-14 shrink-0 items-center gap-3 border-b px-3 md:pr-16 md:pl-6">
        <Avatar class="h-8 w-8 text-sm" src={props.friend.picture || ""}>
          {initial(props.friend)}
        </Avatar>
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-sm leading-5 font-semibold">{props.friend.username}</span>
          <span class="truncate text-xs leading-4 text-muted-foreground">{props.friend.email}</span>
        </div>
        <button
          type="button"
          onClick={openSecurity}
          disabled={isOpening() || contactStates().length === 0}
          class="flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
        >
          <Show when={isVerified()} fallback={<ShieldAlert class="h-4 w-4" />}>
            <ShieldCheck class="h-4 w-4 text-success" />
          </Show>
          {isVerified() ? "Verified" : "Security"}
        </button>
      </div>

      <Show when={notice()}>
        {(current) => (
          <div
            class={[
              "shrink-0 border-b border-l-4 px-3 py-2 text-sm md:pl-5",
              current().urgent
                ? "border-l-destructive bg-destructive/8 text-destructive"
                : "border-l-muted-foreground/50 bg-accent text-foreground",
            ]}
            role={current().urgent ? "alert" : "status"}
          >
            {current().text}
            <Show when={contactStates().length > 0}>
              <button
                type="button"
                onClick={openSecurity}
                disabled={isOpening()}
                class="ml-1 font-semibold underline underline-offset-2"
              >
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
