import type { SafeUser } from "@chat/core/types";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { checkDevice, deviceReady } from "@/chat";
import { useRouter } from "@/lib/navigation";
import { OtherAccount } from "./OtherAccount";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";

export function DeviceSetupCheck({
  user,
  children,
}: {
  user: SafeUser;
  children: ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<
    "checking" | "ready" | "failed" | "other-account"
  >("checking");

  const check = useCallback(async () => {
    try {
      const result = await checkDevice(user);
      if (result === "setup") {
        router.replace("/setup-device");
        return;
      }
      if (result === "ready") {
        deviceReady();
      }
      setState(result);
    } catch {
      // A network problem must not send anyone through setup again.
      setState("failed");
    }
  }, [router, user]);
  useEffect(() => {
    check();
  }, [check]);

  switch (state) {
    case "checking":
      return (
        <div className="w-full h-full flex items-center justify-center">
          <Spinner />
        </div>
      );
    case "failed":
      return (
        <div className="w-full h-full flex flex-col gap-4 items-center justify-center">
          <p>Couldn't open your encrypted data.</p>
          <Button onClick={check}>Try again</Button>
        </div>
      );
    case "other-account":
      return <OtherAccount onDone={check} />;
    default:
      return <>{children}</>;
  }
}
