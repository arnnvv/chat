import { resendOTPForgotPassword, verifyOTPForgotPassword } from "@/actions";
import { OTPInput } from "@/components/OTPInput";
import { emailSegment } from "@/lib/utils";

export function ForgotOTPPage(props: { email: string }) {
  return (
    <div class="page-gradient">
      <div class="otp-page">
        <h1 class="otp-title">Enter OTP</h1>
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
