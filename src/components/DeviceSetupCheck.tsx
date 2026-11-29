"use client";

import { useRouter } from "next/navigation";
import { type JSX, type ReactNode, useEffect, useState } from "react";
import { getCurrentDeviceStateAction } from "@/actions";
import { maintainDeviceKeys } from "@/lib/crypto/client";
import { sessionStore } from "@/lib/crypto/session-store";
import { cryptoStore } from "@/lib/crypto-store";
import { Spinner } from "./ui/spinner";

export function DeviceSetupCheck({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [isChecking, setIsChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const checkDeviceSetup = async () => {
      try {
        const storedDeviceId = await cryptoStore.getDeviceId();
        const identityKeys = await sessionStore.getIdentityKeys();
        const activeSignedPreKey = await sessionStore.getActiveSignedPreKey();

        if (!storedDeviceId || !identityKeys || !activeSignedPreKey) {
          router.replace("/setup-device");
          return;
        }

        const deviceId = Number.parseInt(storedDeviceId, 10);
        if (!Number.isInteger(deviceId)) {
          router.replace("/setup-device");
          return;
        }

        const deviceState = await getCurrentDeviceStateAction(deviceId);
        if (!deviceState.success) {
          router.replace("/setup-device");
          return;
        }

        // Key maintenance is best effort: a network hiccup here must not
        // send the user through device setup, which would wipe pre-keys.
        try {
          await maintainDeviceKeys(deviceId);
        } catch (error) {
          console.error("Key maintenance failed:", error);
        }
      } catch {
        router.replace("/setup-device");
        return;
      }

      if (!cancelled) {
        setIsChecking(false);
      }
    };

    checkDeviceSetup();

    return () => {
      cancelled = true;
    };
  }, [router]);

  if (isChecking) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return <>{children}</>;
}
