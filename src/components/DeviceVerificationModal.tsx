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
      <h3 className="font-semibold text-sm">{title}</h3>
      <ul className="mt-1 space-y-1">
        {devices.map((device) => {
          const state = trustStateFor(device, trust);
          return (
            <li
              key={device.id}
              className="flex items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1 text-sm"
            >
              <span className="truncate">
                {device.name}
                {device.id === trust.ownDeviceId ? " (this device)" : ""}
              </span>
              <span className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-xs">
                  {deviceFingerprint(device)}
                </span>
                <span
                  className={
                    state === "changed"
                      ? "text-xs font-semibold text-red-600"
                      : state === "verified"
                        ? "text-xs text-green-700"
                        : "text-xs text-yellow-700"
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
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white p-6 rounded-lg shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
        <h2 className="text-2xl font-bold flex items-center gap-2">
          <ShieldCheck className="text-blue-500" /> Chat security
        </h2>
        <p className="text-gray-600 mt-2 text-sm">
          Optional: to rule out interception, compare this number with{" "}
          <span className="font-semibold">{chatPartner.username}</span> in
          person or on a call you trust. It covers every device of both of you,
          so it only matches if you both see exactly the same devices and keys.
        </p>
        <div className="my-4 p-4 bg-gray-100 rounded-md text-center">
          <div className="text-lg font-mono tracking-wider break-words">
            {snapshot.safetyNumber}
          </div>
        </div>

        <div className="space-y-3">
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
        <p className="mt-3 text-xs text-gray-500">
          Check that every device under &ldquo;Your devices&rdquo; is one you
          own: each device shows its own code here as &ldquo;(this
          device)&rdquo;. Ask {chatPartner.username} to do the same for theirs.
          An unknown device means someone may be listening in.
        </p>

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {needsDecision && (
            <Button variant="ghost" onClick={handleAccept} disabled={isPending}>
              Accept without verifying
            </Button>
          )}
          <Button onClick={handleVerify} disabled={isPending}>
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Numbers match — trust these devices
          </Button>
        </div>
      </div>
    </div>
  );
}
