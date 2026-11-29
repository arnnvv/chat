import { useNavigate } from "@solidjs/router";
import { createSignal, onSettled, Repeat, Show } from "solid-js";
import { toast } from "solid-sonner";

import type { ActionResult } from "@/actions";

const OTP_LENGTH = 8;

export function OTPInput(props: {
  userEmail: string;
  /** Whether the code has to say whose it is, because nobody is logged in. */
  sendEmail?: boolean;
  verify: (form: FormData) => Promise<ActionResult>;
  resend: () => Promise<ActionResult>;
  next: string;
  replace?: boolean;
}) {
  const navigate = useNavigate();
  const [isPending, setIsPending] = createSignal(false);
  const [isResending, setIsResending] = createSignal(false);
  const [cooldown, setCooldown] = createSignal(0);
  const inputs: HTMLInputElement[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  onSettled(() => () => clearInterval(timer));

  const handleInput = (input: HTMLInputElement, index: number) => {
    input.value = input.value.toUpperCase();
    if (input.value.length !== 1) return;
    if (index < OTP_LENGTH - 1) {
      inputs[index + 1]?.focus();
    } else {
      input.form?.requestSubmit();
    }
  };

  const handleSubmit = async (event: SubmitEvent & { currentTarget: HTMLFormElement }) => {
    event.preventDefault();
    if (isPending()) return;
    setIsPending(true);
    const result = await props.verify(new FormData(event.currentTarget));
    setIsPending(false);
    if (result.success) {
      toast.success(result.message);
      navigate(props.next, { replace: props.replace });
    } else {
      toast.error(result.message || "Invalid OTP");
    }
  };

  const handleResend = async () => {
    if (cooldown() > 0) return;
    setIsResending(true);
    const result = await props.resend();
    setIsResending(false);
    if (!result.success) {
      toast.error(result.message || "Resend failed");
      return;
    }
    toast.success(result.message);
    setCooldown(60);
    timer = setInterval(() => {
      setCooldown((left) => {
        if (left <= 1) clearInterval(timer);
        return Math.max(0, left - 1);
      });
    }, 1000);
  };

  return (
    <div>
      <form onSubmit={handleSubmit}>
        <Show when={props.sendEmail}>
          <input type="hidden" name="userEmail" value={props.userEmail} />
        </Show>
        <div class="flex justify-center space-x-4">
          <Repeat count={OTP_LENGTH}>
            {(index) => (
              <input
                type="text"
                name={`otp[${index}]`}
                pattern="[A-Za-z0-9]"
                maxlength={1}
                required
                class="h-16 w-12 border-b-2 border-gray-300 bg-transparent text-center text-2xl text-gray-800 uppercase transition-colors focus:border-blue-500 focus:outline-none"
                onInput={(event) => handleInput(event.currentTarget, index)}
                onKeyDown={(event) => {
                  if (event.key === "Backspace" && !event.currentTarget.value) {
                    inputs[index - 1]?.focus();
                  }
                }}
                ref={(element) => {
                  inputs[index] = element;
                }}
              />
            )}
          </Repeat>
        </div>
        <button type="submit" disabled={isPending()} class="hidden" />
      </form>
      <div class="mt-4 flex items-center justify-between px-2">
        <button
          type="button"
          onClick={handleResend}
          disabled={isResending() || cooldown() > 0}
          class="text-sm text-blue-600 transition-colors hover:text-blue-800 disabled:cursor-not-allowed disabled:text-gray-400"
        >
          {cooldown() > 0 ? `Resend OTP in ${cooldown()}s` : "Didn't Receive OTP?"}
        </button>
        <p class="text-right text-sm text-gray-600">The OTP was sent to {props.userEmail}.</p>
      </div>
    </div>
  );
}
