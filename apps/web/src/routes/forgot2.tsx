import { resendOTPForgotPassword, verifyOTPForgotPassword } from "@/actions";
import { OTPInput } from "@/components/OTPInput";
import { emailSegment } from "@/lib/utils";

export function ForgotOTPPage(props: { email: string }) {
  return (
    <div class="flex min-h-screen items-center justify-center bg-linear-to-br from-gray-50 to-blue-50 p-4">
      <div class="w-full max-w-md text-center">
        <h1 class="mb-6 text-4xl font-bold text-gray-800">Enter OTP</h1>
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
