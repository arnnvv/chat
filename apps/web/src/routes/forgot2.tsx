import { resendOTPForgotPassword, verifyOTPForgotPassword } from "@/actions";
import { OTPInput } from "@/components/OTPInput";
import { emailSegment } from "@/lib/utils";

export function ForgotOTPPage(props: { email: string }) {
  return (
    <div class="flex min-h-dvh items-center justify-center bg-background p-4">
      <div class="w-full max-w-md text-center">
        <h1 class="mb-8 text-2xl font-semibold tracking-tight">Enter OTP</h1>
        <OTPInput
          userEmail={props.email}
          sendEmail
          verify={verifyOTPForgotPassword}
          resend={() => resendOTPForgotPassword(props.email)}
          next={`/new-password/${emailSegment(props.email)}`}
        />
      </div>
    </div>
  );
}
