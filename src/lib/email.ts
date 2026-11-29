import { createTransport } from "nodemailer";
import { appConfig } from "./config";
import { db } from "./db";
import type { EmailVerificationRequest } from "./db/rows";
import { generateRandomOTP } from "./otp";

export const createEmailVerificationRequest = async (
  userId: number,
  email: string,
): Promise<EmailVerificationRequest> => {
  deleteUserEmailVerificationRequest(userId);

  const code: string = generateRandomOTP();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 10);
  const [rea] = await db<{ id: number }>`
    INSERT INTO chat_email_verification_request (user_id, email, code, expires_at)
    VALUES (${userId}, ${email}, ${code}, ${expiresAt})
    RETURNING id
  `;

  const request: EmailVerificationRequest = {
    id: rea.id,
    userId,
    code,
    email,
    expiresAt,
  };
  return request;
};

export const deleteUserEmailVerificationRequest = async (userId: number) => {
  await db`DELETE FROM chat_email_verification_request WHERE user_id = ${userId}`;
};

export const sendVerificationEmail = async (email: string, code: string) => {
  const transporter = createTransport({
    host: appConfig.email.smtpHost,
    port: appConfig.email.smtpPort,
    secure: true,
    auth: {
      user: appConfig.email.user,
      pass: appConfig.email.pass,
    },
  });

  const mailOptions = {
    from: appConfig.email.user,
    to: email,
    subject: "Your OTP",
    text: `Your OTP is ${code}`,
  };

  try {
    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.error("Error sending email:", error);
    throw error;
  }
};

export const sendEmail = async ({
  userId,
  email,
}: {
  userId: number;
  email: string;
}) => {
  const emailVerificationRequest = await createEmailVerificationRequest(
    userId,
    email,
  );

  sendVerificationEmail(
    emailVerificationRequest.email,
    emailVerificationRequest.code,
  );
};
