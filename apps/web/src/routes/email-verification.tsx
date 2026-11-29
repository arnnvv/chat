import { resendOTPAction, verifyOTPAction } from "@/actions";
import { OTPInput } from "@/components/OTPInput";

export function EmailVerificationPage(props: { email: string }) {
  return (
    <div class="page-gradient">
      <div class="otp-page">
        <h1 class="otp-title">Enter OTP</h1>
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
