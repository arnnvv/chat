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

  const check = async (id: number) => {
    try {
      const result = await checkDevice({ id });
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
      setState("failed");
    }
  };
  createEffect(
    createMemo(() => member().id),
    (id) => {
      void check(id);
    },
  );
  const retry = () => void check(member().id);

  return (
    <Switch>
      <Match when={state() === "checking"}>
        <div class="flex h-full w-full items-center justify-center">
          <Spinner />
        </div>
      </Match>
      <Match when={state() === "failed"}>
        <div class="flex h-full w-full flex-col items-center justify-center gap-4">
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
