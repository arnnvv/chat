"use client";

import { Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  type DeviceTrustState,
  isUsable,
  type TrustContext,
  trustStateFor,
  trustStore,
} from "@/lib/crypto/trust-store";
import type { UserWithDevices } from "@/lib/getFriends";
import {
  capableDevices,
  deviceFingerprint,
  generateSafetyNumber,
} from "@/lib/safety-number";
import { Button } from "./ui/button";

interface DeviceVerificationModalProps {
  sessionUser: UserWithDevices;
  chatPartner: UserWithDevices;
  ownDevices: UserWithDevices["devices"];
  contactDevices: UserWithDevices["devices"];
  trust: TrustContext;
  onClose: () => void;
  onVerified: () => void;
}

const STATE_LABELS: Record<DeviceTrustState, string> = {
  verified: "Verified",
  trusted: "Not verified",
  new: "New",
  changed: "Keys changed",
  unsupported: "Unsupported",
};

function DeviceList({
  title,
  devices,
  trust,
}: {
  title: string;
  devices: UserWithDevices["devices"];
  trust: TrustContext;
}) {
  return (
    <div>
      <h3 className="device-list-title">{title}</h3>
      <ul className="device-list">
        {devices.map((device) => {
          const state = trustStateFor(device, trust);
          return (
            <li key={device.id} className="device-row">
              <span className="truncate">
                {device.name}
                {device.id === trust.ownDeviceId ? " (this device)" : ""}
              </span>
              <span className="device-details">
                <span className="device-fingerprint">
                  {deviceFingerprint(device)}
                </span>
                <span
                  className={
                    state === "changed"
                      ? "device-state device-state-changed"
                      : state === "verified"
                        ? "device-state device-state-trusted"
                        : "device-state device-state-new"
                  }
                >
                  {STATE_LABELS[state]}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DeviceVerificationModal({
  sessionUser,
  chatPartner,
  ownDevices: currentOwnDevices,
  contactDevices,
  trust,
  onClose,
  onVerified,
}: DeviceVerificationModalProps) {
  const [isPending, setIsPending] = useState(false);

  // Snapshot what is being compared, so we pin exactly the keys that went
  // into the number on screen and nothing that arrives later.
  const [snapshot] = useState(() => {
    const ownDevices = capableDevices(
      currentOwnDevices.filter((d) => d.userId === sessionUser.id),
    );
    const partnerDevices = capableDevices(
      contactDevices.filter((d) => d.userId === chatPartner.id),
    );
    return {
      ownDevices,
      partnerDevices,
      safetyNumber: generateSafetyNumber(
        { userId: sessionUser.id, devices: ownDevices },
        { userId: chatPartner.id, devices: partnerDevices },
      ),
    };
  });

  const needsDecision = snapshot.partnerDevices.some(
    (device) => !isUsable(trustStateFor(device, trust)),
  );

  const handleAccept = async () => {
    setIsPending(true);
    try {
      await trustStore.acceptWithoutVerifying(
        chatPartner.id,
        snapshot.partnerDevices,
      );
      onVerified();
    } catch {
      toast.error("Could not save this choice on this device.");
    } finally {
      setIsPending(false);
    }
  };

  const handleVerify = async () => {
    setIsPending(true);
    try {
      await trustStore.pinDevices([
        ...snapshot.ownDevices,
        ...snapshot.partnerDevices,
      ]);
      toast.success("Devices verified on this browser.");
      onVerified();
    } catch {
      toast.error("Could not save verification on this device.");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="dialog-backdrop">
      <div className="dialog">
        <h2 className="dialog-title">
          <ShieldCheck className="dialog-title-icon" /> Chat security
        </h2>
        <p className="dialog-text">
          Optional: to rule out interception, compare this number with{" "}
          <span className="dialog-strong">{chatPartner.username}</span> in
          person or on a call you trust. It covers every device of both of you,
          so it only matches if you both see exactly the same devices and keys.
        </p>
        <div className="dialog-number">
          <div className="dialog-number-text">{snapshot.safetyNumber}</div>
        </div>

        <div className="stack-3">
          <DeviceList
            title="Your devices"
            devices={snapshot.ownDevices}
            trust={trust}
          />
          <DeviceList
            title={`${chatPartner.username}'s devices`}
            devices={snapshot.partnerDevices}
            trust={trust}
          />
        </div>
        <p className="dialog-note">
          Check that every device under &ldquo;Your devices&rdquo; is one you
          own: each device shows its own code here as &ldquo;(this
          device)&rdquo;. Ask {chatPartner.username} to do the same for theirs.
          An unknown device means someone may be listening in.
        </p>

        <div className="dialog-actions">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {needsDecision && (
            <Button variant="ghost" onClick={handleAccept} disabled={isPending}>
              Accept without verifying
            </Button>
          )}
          <Button onClick={handleVerify} disabled={isPending}>
            {isPending && <Loader2 className="icon-spin" />}
            Numbers match — trust these devices
          </Button>
        </div>
      </div>
    </div>
  );
}
