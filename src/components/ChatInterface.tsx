"use client";

import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { getChatDevicesAction } from "@/actions";
import { ChatInput } from "@/components/ChatInput";
import { DeviceVerificationModal } from "@/components/DeviceVerificationModal";
import { MessagesComp } from "@/components/MessagesComp";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  loadTrustContext,
  type TrustContext,
  trustStateFor,
} from "@/lib/crypto/trust-store";
import type { Message } from "@/lib/db/rows";
import type { UserWithDevices } from "@/lib/getFriends";

interface ChatInterfaceProps {
  chatId: string;
  chatPartner: UserWithDevices;
  sessionUser: UserWithDevices;
  initialMessages: Message[];
}

export default function ChatInterface({
  chatId,
  chatPartner,
  sessionUser,
  initialMessages,
}: ChatInterfaceProps) {
  const [trust, setTrust] = useState<TrustContext | null>(null);
  const [trustVersion, setTrustVersion] = useState(0);
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  const [devices, setDevices] = useState({
    own: sessionUser.devices,
    contact: chatPartner.devices,
  });

  const refreshTrust = useCallback(async () => {
    const [current, context] = await Promise.all([
      getChatDevicesAction(chatPartner.id).catch(() => null),
      loadTrustContext(),
    ]);
    if (current) {
      setDevices(current);
    }
    setTrust(context);
  }, [chatPartner.id]);

  // Pick up devices added since the page loaded.
  useEffect(() => {
    refreshTrust();
    window.addEventListener("focus", refreshTrust);
    return () => window.removeEventListener("focus", refreshTrust);
  }, [refreshTrust]);

  const contactStates = trust
    ? devices.contact
        .map((d) => trustStateFor(d, trust))
        .filter((state) => state !== "unsupported")
    : [];
  const ownStates = trust
    ? devices.own.map((d) => trustStateFor(d, trust))
    : [];
  const contactWasVerified =
    trust !== null &&
    Array.from(trust.pins.values()).some(
      (pin) => pin.userId === chatPartner.id && pin.verifiedAt !== null,
    );
  const contactHasPasskey = trust?.passkeys.has(chatPartner.id) ?? false;

  const isVerified =
    contactStates.length > 0 && contactStates.every((s) => s === "verified");
  const hasChangedKeys =
    contactStates.includes("changed") || ownStates.includes("changed");
  const hasNewVerifiedDevice =
    (contactWasVerified || contactHasPasskey) && contactStates.includes("new");
  const hasUnlinkedOwnDevice = ownStates.includes("new");

  let notice: { text: string; urgent: boolean } | null = null;
  if (trust && contactStates.length === 0) {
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
    <div className="chat">
      {showVerificationModal && trust && (
        <DeviceVerificationModal
          ownDevices={devices.own}
          contactDevices={devices.contact}
          sessionUser={sessionUser}
          chatPartner={chatPartner}
          trust={trust}
          onClose={() => setShowVerificationModal(false)}
          onVerified={handleVerified}
        />
      )}

      <div className="chat-header">
        <div className="chat-partner">
          <div className="relative">
            <div className="chat-partner-avatar">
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
          <div className="chat-partner-names">
            <div className="chat-partner-title">
              <span className="chat-partner-name">{chatPartner.username}</span>
            </div>
            <span className="chat-partner-email">{chatPartner.email}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={openSecurity}
          disabled={contactStates.length === 0}
          className="chat-security"
        >
          {isVerified ? (
            <ShieldCheck className="chat-security-verified" />
          ) : (
            <ShieldAlert className="icon-4" />
          )}
          {isVerified ? "Verified" : "Security"}
        </button>
      </div>

      {notice && (
        <div
          className={
            notice.urgent
              ? "chat-notice chat-notice-urgent"
              : "chat-notice chat-notice-calm"
          }
          role={notice.urgent ? "alert" : "status"}
        >
          {notice.text}
          {contactStates.length > 0 && (
            <button
              type="button"
              onClick={openSecurity}
              className="chat-notice-review"
            >
              Review
            </button>
          )}
        </div>
      )}

      <MessagesComp
        chatId={chatId}
        chatPartner={chatPartner}
        sessionImg={sessionUser.picture}
        sessionId={sessionUser.id}
        initialMessages={initialMessages}
        trustVersion={trustVersion}
      />
      <ChatInput receiver={chatPartner} onSent={refreshTrust} />
    </div>
  );
}
