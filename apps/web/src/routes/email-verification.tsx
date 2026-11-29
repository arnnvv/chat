import { OTPInput } from "@/components/OTPInput";

export function EmailVerificationPage({ email }: { email: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50 p-4">
      <div className="w-full max-w-md text-center">
        <h1 className="text-4xl font-bold mb-6 text-gray-800">Enter OTP</h1>
        <OTPInput userEmail={email} />
      </div>
    </div>
  );
}
