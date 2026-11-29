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
      <h3 class="text-sm font-semibold">{props.title}</h3>
      <ul class="mt-1 space-y-1">
        <For each={props.devices} keyed={(device) => device.id}>
          {(device) => (
            <li class="flex items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1 text-sm">
              <span class="truncate">
                {device().name}
                {device().id === props.trust.ownDeviceId ? " (this device)" : ""}
              </span>
              <span class="flex shrink-0 items-center gap-2">
                <span class="font-mono text-xs">{deviceFingerprint(device())}</span>
                <span
                  class={[
                    "text-xs",
                    {
                      "font-semibold text-red-600": stateOf(device()) === "changed",
                      "text-green-700": stateOf(device()) === "verified",
                      "text-yellow-700": !["changed", "verified"].includes(stateOf(device())),
                    },
                  ]}
                >
                  {STATE_LABELS[stateOf(device())]}
                </span>
                <Show when={canApprove(device())}>
                  <button
                    type="button"
                    class="text-xs font-semibold underline"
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
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div class="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-6 shadow-xl">
        <h2 class="flex items-center gap-2 text-2xl font-bold">
          <ShieldCheck class="text-blue-500" /> Chat security
        </h2>
        <p class="mt-2 text-sm text-gray-600">
          Optional: to rule out interception, compare this number with{" "}
          <span class="font-semibold">{props.friend.username}</span> in person or on a call you
          trust. It covers every device of both of you, so it only matches if you both see exactly
          the same devices and keys.
        </p>
        <div class="my-4 rounded-md bg-gray-100 p-4 text-center">
          <div class="font-mono text-lg tracking-wider wrap-break-word">
            {snapshot().safetyNumber}
          </div>
        </div>

        <div class="space-y-3">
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
        <p class="mt-3 text-xs text-gray-500">
          {ownDevices().some(isUntrusted)
            ? "Approve a device under “Your devices” only if you own it: each device shows its own code here as “(this device)”. The number covers only the ones you approved."
            : "Check that every device under “Your devices” is one you own: each device shows its own code here as “(this device)”."}{" "}
          Ask {props.friend.username} to do the same for theirs. An unknown device means someone may
          be listening in.
        </p>

        <div class="mt-6 flex flex-wrap justify-end gap-3">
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
              <Loader2 class="mr-2 h-4 w-4 animate-spin" />
            </Show>
            Numbers match — trust these devices
          </Button>
        </div>
      </div>
    </div>
  );
}
