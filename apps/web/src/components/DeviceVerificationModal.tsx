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
import type { ChatDevices, PublicDeviceInfo, SafeUser } from "@chat/core/types";
import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import { toast } from "solid-sonner";

import { Button } from "@/components/ui/button";
import { Loader2, ShieldCheck } from "@/components/ui/icons";
import { MemberContext } from "@/session";

const STATE_LABELS: Record<DeviceTrustState, string> = {
  verified: "Verified",
  trusted: "Not verified",
  new: "New",
  changed: "Keys changed",
  unsupported: "Unsupported",
};

function DeviceList(props: {
  title: string;
  onApprove?: (device: PublicDeviceInfo) => void;
  devices: PublicDeviceInfo[];
  trust: TrustContext;
}) {
  const stateOf = (device: PublicDeviceInfo) => trustStateFor(device, props.trust);
  const canApprove = (device: PublicDeviceInfo) =>
    props.onApprove !== undefined &&
    device.id !== props.trust.ownDeviceId &&
    ["new", "changed"].includes(stateOf(device));

  return (
    <div>
      <h3 class="device-list-title">{props.title}</h3>
      <ul class="device-list">
        <For each={props.devices} keyed={(device) => device.id}>
          {(device) => (
            <li class="device-row">
              <span class="truncate">
                {device().name}
                {device().id === props.trust.ownDeviceId ? " (this device)" : ""}
              </span>
              <span class="device-details">
                <span class="device-fingerprint">{deviceFingerprint(device())}</span>
                <span
                  class={[
                    "device-state",
                    {
                      "device-state-changed": stateOf(device()) === "changed",
                      "device-state-trusted": stateOf(device()) === "verified",
                      "device-state-new": !["changed", "verified"].includes(stateOf(device())),
                    },
                  ]}
                >
                  {STATE_LABELS[stateOf(device())]}
                </span>
                <Show when={canApprove(device())}>
                  <button
                    type="button"
                    class="device-approve"
                    onClick={() => props.onApprove?.(device())}
                  >
                    Approve
                  </button>
                </Show>
              </span>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}

export function DeviceVerificationModal(props: {
  friend: SafeUser;
  devices: ChatDevices;
  trust: TrustContext;
  onClose: () => void;
  onVerified: () => void;
  onOwnDeviceApproved: () => void;
}) {
  const member = useContext(MemberContext);
  const [isPending, setIsPending] = createSignal(false);

  // Pins exactly the keys that went into the number on screen. Our own side
  // holds only devices we approved, so a device the server invented for us
  // makes the numbers differ.
  const snapshot = createMemo(() => {
    const parties = safetyNumberParties(member().id, props.friend.id, props.devices, props.trust);
    return {
      ownDevices: parties.own.devices,
      partnerDevices: parties.contact.devices,
      safetyNumber: generateSafetyNumber(parties.own, parties.contact),
    };
  });
  const ownDevices = createMemo(() => capableDevices(props.devices.own));
  const isUntrusted = (device: PublicDeviceInfo) => !isUsable(trustStateFor(device, props.trust));

  const handleApprove = async (device: PublicDeviceInfo) => {
    try {
      await trustStore.approveOwnDevice(device);
      props.onOwnDeviceApproved();
    } catch {
      toast.error("Could not save this choice on this device.");
    }
  };

  const decide = async (task: () => Promise<unknown>, done: string | null, failed: string) => {
    setIsPending(true);
    try {
      await task();
      if (done) toast.success(done);
      props.onVerified();
    } catch {
      toast.error(failed);
    } finally {
      setIsPending(false);
    }
  };

  const handleAccept = () => {
    const { partnerDevices } = snapshot();
    const { id } = props.friend;
    void decide(
      () => trustStore.acceptWithoutVerifying(id, partnerDevices),
      null,
      "Could not save this choice on this device.",
    );
  };

  const handleVerify = () => {
    const { ownDevices: own, partnerDevices } = snapshot();
    void decide(
      () => trustStore.pinDevices([...own, ...partnerDevices]),
      "Devices verified on this browser.",
      "Could not save verification on this device.",
    );
  };

  return (
    <div class="dialog-backdrop">
      <div class="dialog">
        <h2 class="dialog-title">
          <ShieldCheck class="dialog-title-icon" /> Chat security
        </h2>
        <p class="dialog-text">
          Optional: to rule out interception, compare this number with{" "}
          <span class="dialog-strong">{props.friend.username}</span> in person or on a call you
          trust. It covers every device of both of you, so it only matches if you both see exactly
          the same devices and keys.
        </p>
        <div class="dialog-number">
          <div class="dialog-number-text">{snapshot().safetyNumber}</div>
        </div>

        <div class="stack-3">
          <DeviceList
            title="Your devices"
            devices={ownDevices()}
            trust={props.trust}
            onApprove={(device) => void handleApprove(device)}
          />
          <DeviceList
            title={`${props.friend.username}'s devices`}
            devices={snapshot().partnerDevices}
            trust={props.trust}
          />
        </div>
        <p class="dialog-note">
          {ownDevices().some(isUntrusted)
            ? "Approve a device under “Your devices” only if you own it: each device shows its own code here as “(this device)”. The number covers only the ones you approved."
            : "Check that every device under “Your devices” is one you own: each device shows its own code here as “(this device)”."}{" "}
          Ask {props.friend.username} to do the same for theirs. An unknown device means someone may
          be listening in.
        </p>

        <div class="dialog-actions">
          <Button variant="ghost" onClick={() => props.onClose()}>
            Close
          </Button>
          <Show when={snapshot().partnerDevices.some(isUntrusted)}>
            <Button variant="ghost" onClick={handleAccept} disabled={isPending()}>
              Accept without verifying
            </Button>
          </Show>
          <Button onClick={handleVerify} disabled={isPending()}>
            <Show when={isPending()}>
              <Loader2 class="icon-spin" />
            </Show>
            Numbers match — trust these devices
          </Button>
        </div>
      </div>
    </div>
  );
}
