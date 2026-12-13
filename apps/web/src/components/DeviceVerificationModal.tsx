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
      <h3 class="text-sm font-medium">{props.title}</h3>
      <ul class="mt-1.5 divide-y rounded-md border">
        <For each={props.devices} keyed={(device) => device.id}>
          {(device) => (
            <li class="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
              <span class="min-w-0 truncate">
                {device().name}
                {device().id === props.trust.ownDeviceId ? " (this device)" : ""}
              </span>
              <span class="flex shrink-0 items-center gap-2">
                <span class="font-mono text-xs text-muted-foreground">
                  {deviceFingerprint(device())}
                </span>
                <span
                  class={[
                    "text-xs",
                    {
                      "font-semibold text-destructive": stateOf(device()) === "changed",
                      "text-success": stateOf(device()) === "verified",
                      "text-warning": !["changed", "verified"].includes(stateOf(device())),
                    },
                  ]}
                >
                  {STATE_LABELS[stateOf(device())]}
                </span>
                <Show when={canApprove(device())}>
                  <button
                    type="button"
                    class="text-xs font-semibold underline underline-offset-2"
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
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-3 sm:p-4">
      <div class="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-xl border bg-card p-5 shadow-xl sm:p-6">
        <h2 class="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <ShieldCheck class="h-5 w-5 text-highlight" /> Chat security
        </h2>
        <p class="mt-2 text-sm text-muted-foreground">
          Optional: to rule out interception, compare this number with{" "}
          <span class="font-medium text-foreground">{props.friend.username}</span> in person or on a
          call you trust. It covers every device of both of you, so it only matches if you both see
          exactly the same devices and keys.
        </p>
        <div class="my-5 rounded-lg bg-accent p-4 text-center">
          <div class="font-mono text-base tracking-wider wrap-break-word sm:text-lg">
            {snapshot().safetyNumber}
          </div>
        </div>

        <div class="space-y-4">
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
        <p class="mt-4 text-xs leading-relaxed text-muted-foreground">
          {ownDevices().some(isUntrusted)
            ? "Approve a device under “Your devices” only if you own it: each device shows its own code here as “(this device)”. The number covers only the ones you approved."
            : "Check that every device under “Your devices” is one you own: each device shows its own code here as “(this device)”."}{" "}
          Ask {props.friend.username} to do the same for theirs. An unknown device means someone may
          be listening in.
        </p>

        <div class="mt-6 flex flex-wrap justify-end gap-2">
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
