import { resendOTPAction, verifyOTPAction } from "@/actions";
import { OTPInput } from "@/components/OTPInput";

export function EmailVerificationPage(props: { email: string }) {
  return (
    <div class="flex min-h-dvh items-center justify-center bg-background p-4">
      <div class="w-full max-w-md text-center">
        <h1 class="mb-8 text-2xl font-semibold tracking-tight">Enter OTP</h1>
        <OTPInput
          userEmail={props.email}
          verify={verifyOTPAction}
          resend={resendOTPAction}
          next="/"
          replace
        />
      </div>
    </div>
  );
}
