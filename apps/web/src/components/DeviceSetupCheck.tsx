import { useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, Match, Switch, useContext } from "solid-js";

import { checkDevice, deviceReady } from "@/chat";
import { OtherAccount } from "@/components/OtherAccount";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { MemberContext } from "@/session";

export function DeviceSetupCheck(props: { children: JSX.Element }) {
  const navigate = useNavigate();
  const member = useContext(MemberContext);
  const [state, setState] = createSignal<"checking" | "ready" | "failed" | "other-account">(
    "checking",
  );

  let attempt = 0;
  const check = async (id: number) => {
    const current = ++attempt;
    try {
      const result = await checkDevice({ id });
      if (current !== attempt) return;
      if (result === "setup") {
        navigate("/setup-device", { replace: true });
        return;
      }
      if (result === "ready") {
        deviceReady();
      }
      setState(result);
    } catch {
      // A network problem must not send anyone through setup again.
      if (current === attempt) setState("failed");
    }
  };
  createEffect(
    createMemo(() => member().id),
    (id) => {
      void check(id);
      return () => {
        attempt += 1;
      };
    },
  );
  const retry = () => void check(member().id);

  return (
    <Switch>
      <Match when={state() === "checking"}>
        <div class="flex min-h-64 w-full flex-1 items-center justify-center md:h-full">
          <Spinner />
        </div>
      </Match>
      <Match when={state() === "failed"}>
        <div class="flex min-h-64 w-full flex-1 flex-col items-center justify-center gap-4 p-4 text-center md:h-full">
          <p>Couldn't open your encrypted data.</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      </Match>
      <Match when={state() === "other-account"}>
        <OtherAccount onDone={retry} />
      </Match>
      <Match when={state() === "ready"}>{props.children}</Match>
    </Switch>
  );
}
