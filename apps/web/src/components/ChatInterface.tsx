import {
  loadTrustContext,
  type TrustContext,
  trustStateFor,
} from "@chat/core/trust-store";
import type {
  ChatDevices,
  Friend,
  PublicDeviceInfo,
  SafeUser,
} from "@chat/core/types";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { transport } from "@/api";
import { useChat } from "@/chat";
import { ChatInput } from "@/components/ChatInput";
import { DeviceVerificationModal } from "@/components/DeviceVerificationModal";
import { MessagesComp } from "@/components/MessagesComp";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface ChatInterfaceProps {
  chatPartner: Friend;
  sessionUser: SafeUser;
}

export function ChatInterface({
  chatPartner,
  sessionUser,
}: ChatInterfaceProps) {
  const [trust, setTrust] = useState<TrustContext | null>(null);
  const [trustVersion, setTrustVersion] = useState(0);
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  const { revision } = useChat();
  const [devices, setDevices] = useState<ChatDevices>({ own: [], contact: [] });
  const [devicesLoaded, setDevicesLoaded] = useState(false);

  const refreshTrust = useCallback(async () => {
    const [current, context] = await Promise.all([
      transport.getChatDevices(chatPartner.id).catch(() => null),
      loadTrustContext(),
    ]);
    if (current) {
      setDevices(current);
      setDevicesLoaded(true);
    }
    setTrust(context);
  }, [chatPartner.id]);

  // Pick up devices added since the page loaded.
  useEffect(() => {
    void revision;
    void refreshTrust();
    window.addEventListener("focus", refreshTrust);
    return () => window.removeEventListener("focus", refreshTrust);
  }, [refreshTrust, revision]);

  const contactStates = trust
    ? devices.contact
        .map((d: PublicDeviceInfo) => trustStateFor(d, trust))
        .filter((state) => state !== "unsupported")
    : [];
  const ownStates = trust
    ? devices.own.map((d) => trustStateFor(d, trust))
    : [];
  const contactSeenBefore =
    trust !== null &&
    Array.from(trust.pins.values()).some(
      (pin) => pin.userId === chatPartner.id,
    );
  const contactHasPasskey = trust?.passkeys.has(chatPartner.id) ?? false;

  const isVerified =
    contactStates.length > 0 && contactStates.every((s) => s === "verified");
  const hasChangedKeys =
    contactStates.includes("changed") || ownStates.includes("changed");
  const hasNewVerifiedDevice =
    (contactSeenBefore || contactHasPasskey) && contactStates.includes("new");
  const hasUnlinkedOwnDevice = ownStates.includes("new");

  let notice: { text: string; urgent: boolean } | null = null;
  if (trust && devicesLoaded && contactStates.length === 0) {
    notice = {
      text: `${chatPartner.username} hasn't set up a device yet. You can message them once they log in and finish device setup.`,
      urgent: false,
    };
  } else if (hasChangedKeys) {
    notice = {
      text: "Security keys in this chat changed. Sending may be blocked until you review them.",
      urgent: true,
    };
  } else if (hasNewVerifiedDevice) {
    notice = {
      text: `${chatPartner.username} added a device you haven't approved. It won't get your messages until you review it.`,
      urgent: true,
    };
  } else if (hasUnlinkedOwnDevice) {
    notice = {
      text: "Your account has another device that won't get copies of your messages until you approve it.",
      urgent: false,
    };
  }

  const handleVerified = async () => {
    setShowVerificationModal(false);
    await refreshTrust();
    setTrustVersion((v) => v + 1);
  };

  const openSecurity = async () => {
    await refreshTrust();
    setShowVerificationModal(true);
  };

  return (
    <div className="flex-1 justify-between flex flex-col h-full max-h-[calc(100vh-6rem)]">
      {showVerificationModal && trust && (
        <DeviceVerificationModal
          ownDevices={devices.own}
          contactDevices={devices.contact}
          sessionUser={sessionUser}
          chatPartner={chatPartner}
          trust={trust}
          onClose={() => setShowVerificationModal(false)}
          onVerified={handleVerified}
          onOwnDeviceApproved={refreshTrust}
        />
      )}

      <div className="flex sm:items-center justify-between py-3 border-b-2 border-gray-200">
        <div className="relative flex items-center space-x-4">
          <div className="relative">
            <div className="relative w-8 sm:w-12 h-8 sm:h-12">
              <Avatar>
                <AvatarImage src={chatPartner.picture || ""} />
                <AvatarFallback>
                  {chatPartner.username
                    ? chatPartner.username[0]
                    : chatPartner.email[0]}
                </AvatarFallback>
              </Avatar>
            </div>
          </div>
          <div className="flex flex-col leading-tight">
            <div className="text-xl flex items-center">
              <span className="text-gray-700 mr-3 font-semibold">
                {chatPartner.username}
              </span>
            </div>
            <span className="text-sm text-gray-600">{chatPartner.email}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={openSecurity}
          disabled={contactStates.length === 0}
          className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900 disabled:opacity-50"
        >
          {isVerified ? (
            <ShieldCheck className="h-4 w-4 text-green-600" />
          ) : (
            <ShieldAlert className="h-4 w-4" />
          )}
          {isVerified ? "Verified" : "Security"}
        </button>
      </div>

      {notice && (
        <div
          className={
            notice.urgent
              ? "bg-red-100 border-l-4 border-red-500 text-red-700 p-3 text-sm"
              : "bg-gray-100 border-l-4 border-gray-400 text-gray-700 p-3 text-sm"
          }
          role={notice.urgent ? "alert" : "status"}
        >
          {notice.text}
          {contactStates.length > 0 && (
            <button
              type="button"
              onClick={openSecurity}
              className="font-bold underline ml-1"
            >
              Review
            </button>
          )}
        </div>
      )}

      <MessagesComp
        chatPartner={chatPartner}
        sessionImg={sessionUser.picture}
        sessionId={sessionUser.id}
        trustVersion={trustVersion}
      />
      <ChatInput
        receiver={chatPartner}
        sessionId={sessionUser.id}
        onSent={refreshTrust}
      />
    </div>
  );
}
