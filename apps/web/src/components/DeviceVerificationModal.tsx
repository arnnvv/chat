import {
  capableDevices,
  deviceFingerprint,
  generateSafetyNumber,
  safetyNumberParties,
} from "@chat/core/safety-number";
import {
  type DeviceTrustState,
  isUsable,
  type TrustContext,
  trustStateFor,
  trustStore,
} from "@chat/core/trust-store";
import type { PublicDeviceInfo, SafeUser } from "@chat/core/types";
import { Loader2, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

interface DeviceVerificationModalProps {
  sessionUser: SafeUser;
  chatPartner: SafeUser;
  ownDevices: PublicDeviceInfo[];
  contactDevices: PublicDeviceInfo[];
  trust: TrustContext;
  onClose: () => void;
  onVerified: () => void;
  onOwnDeviceApproved: () => void;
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
  onApprove,
}: {
  title: string;
  onApprove?: (device: PublicDeviceInfo) => void;
  devices: PublicDeviceInfo[];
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
                {onApprove &&
                  device.id !== trust.ownDeviceId &&
                  (state === "new" || state === "changed") && (
                    <button
                      type="button"
                      className="text-xs font-semibold underline"
                      onClick={() => onApprove(device)}
                    >
                      Approve
                    </button>
                  )}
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
  onOwnDeviceApproved,
}: DeviceVerificationModalProps) {
  const [isPending, setIsPending] = useState(false);

  // Pins exactly the keys that went into the number on screen. Our own side
  // holds only devices we approved, so a device the server invented for us
  // makes the numbers differ.
  const snapshot = useMemo(() => {
    const parties = safetyNumberParties(
      sessionUser.id,
      chatPartner.id,
      { own: currentOwnDevices, contact: contactDevices },
      trust,
    );
    return {
      ownDevices: parties.own.devices,
      partnerDevices: parties.contact.devices,
      safetyNumber: generateSafetyNumber(parties.own, parties.contact),
    };
  }, [
    chatPartner.id,
    contactDevices,
    currentOwnDevices,
    sessionUser.id,
    trust,
  ]);

  const handleApprove = async (device: PublicDeviceInfo) => {
    try {
      await trustStore.approveOwnDevice(device);
      onOwnDeviceApproved();
    } catch {
      toast.error("Could not save this choice on this device.");
    }
  };

  const hasUnapprovedOwnDevice = capableDevices(currentOwnDevices).some(
    (device) => !isUsable(trustStateFor(device, trust)),
  );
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
            devices={capableDevices(currentOwnDevices)}
            trust={trust}
            onApprove={handleApprove}
          />
          <DeviceList
            title={`${chatPartner.username}'s devices`}
            devices={snapshot.partnerDevices}
            trust={trust}
          />
        </div>
        <p className="mt-3 text-xs text-gray-500">
          {hasUnapprovedOwnDevice ? (
            <>
              Approve a device under &ldquo;Your devices&rdquo; only if you own
              it: each device shows its own code here as &ldquo;(this
              device)&rdquo;. The number covers only the ones you approved.
            </>
          ) : (
            <>
              Check that every device under &ldquo;Your devices&rdquo; is one
              you own: each device shows its own code here as &ldquo;(this
              device)&rdquo;.
            </>
          )}{" "}
          Ask {chatPartner.username} to do the same for theirs. An unknown
          device means someone may be listening in.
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
