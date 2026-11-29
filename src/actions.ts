"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import type { UploadFileResult } from "uploadthing/types";
import {
  createSession,
  generateSessionToken,
  invalidateSession,
  type SessionValidationResult,
  validateSessionToken,
} from "./lib/auth";
import {
  type PasskeyProof,
  parseCertificate,
  verifyCertificate,
  verifyVouch,
} from "./lib/crypto/passkey";
import {
  isRatchetMessagePayload,
  isRatchetRecipientPayload,
  type RatchetMessagePayload,
} from "./lib/crypto/wire-format";
import { verifySignedPreKey } from "./lib/crypto/x3dh";
import { db, type Sql } from "./lib/db";
import {
  areFriends,
  findUserByEmail,
  findUserById,
  findUserWithDevices,
} from "./lib/db/queries";
import {
  type Device,
  type DeviceRow,
  type EmailVerificationRequest,
  type FriendRequest,
  type Message,
  type MessageRow,
  type SignedPreKeyRow,
  toDevice,
  toMessage,
  type User,
} from "./lib/db/rows";
import { deleteUserEmailVerificationRequest, sendEmail } from "./lib/email";
import { decodeBase64 } from "./lib/encoding";
import type { ActionResult } from "./lib/formComtrol";
import {
  hashPassword,
  verifyPasswordHash,
  verifyPasswordStrength,
} from "./lib/password";
import { pusherServer } from "./lib/pusher-server";
import { globalGETRateLimit, globalPOSTRateLimit } from "./lib/request";
import { type PublicDeviceInfo, toPublicDevice } from "./lib/safe-user";
import { deleteSessionTokenCookie, setSessionTokenCookie } from "./lib/session";
import { utapi } from "./lib/upload";
import { chatHrefConstructor, toPusherKey } from "./lib/utils";
import { validateEmail } from "./lib/validate";

export const getCurrentSession = cache(
  async (): Promise<SessionValidationResult> => {
    const token = (await cookies()).get("session")?.value ?? null;
    if (token === null) {
      return {
        session: null,
        user: null,
      };
    }
    const result = await validateSessionToken(token);
    return result;
  },
);

async function areUsersFriends(userIdA: number, userIdB: number) {
  if (userIdA === userIdB) {
    return true;
  }

  return areFriends(userIdA, userIdB);
}

async function requireAuthenticatedUser(): Promise<User> {
  const { user } = await getCurrentSession();
  if (!user) {
    throw new Error("Not authenticated");
  }
  return user;
}

async function findVerificationRequest(
  userId: number,
  code: string,
): Promise<Pick<EmailVerificationRequest, "expiresAt"> | undefined> {
  const [request] = await db<Pick<EmailVerificationRequest, "expiresAt">>`
    SELECT expires_at AS "expiresAt" FROM chat_email_verification_request
    WHERE user_id = ${userId} AND code = ${code}
    LIMIT 1
  `;
  return request;
}

async function findActiveSignedPreKey(
  deviceId: number,
): Promise<SignedPreKeyRow | undefined> {
  const [key] = await db<SignedPreKeyRow>`
    SELECT key_id, public_key, kem_public_key, signature, created_at
    FROM chat_device_signed_prekeys
    WHERE device_id = ${deviceId} AND is_active
    ORDER BY created_at DESC
    LIMIT 1
  `;
  return key;
}

async function insertSignedPreKey(
  sql: Sql,
  deviceId: number,
  key: SignedPreKeyInput,
) {
  await sql`
    INSERT INTO chat_device_signed_prekeys
      (device_id, key_id, public_key, signature, kem_public_key)
    VALUES (${deviceId}, ${key.keyId}, ${key.publicKey}, ${key.signature}, ${key.kemPublicKey})
  `;
}

async function insertOneTimePreKeys(
  sql: Sql,
  deviceId: number,
  keys: OneTimePreKeyInput[],
) {
  await sql`
    INSERT INTO chat_device_one_time_prekeys (device_id, key_id, public_key)
    SELECT ${deviceId}::int, *
    FROM unnest(
      ${keys.map((key) => key.keyId)}::int[],
      ${keys.map((key) => key.publicKey)}::text[]
    )
  `;
}

async function getOwnedDeviceOrThrow(
  userId: number,
  deviceId: number,
): Promise<Device> {
  const [row] = await db<DeviceRow>`
    SELECT * FROM chat_devices WHERE id = ${deviceId} AND user_id = ${userId}
  `;

  if (!row) {
    throw new Error("Device not found for authenticated user.");
  }

  return toDevice(row);
}

export const logInAction = async (
  _: any,
  formData: FormData,
): Promise<{
  success: boolean;
  message: string;
}> => {
  if (!(await globalPOSTRateLimit())) {
    return {
      success: false,
      message: "Too many requests",
    };
  }

  const email = formData.get("email");
  if (typeof email !== "string")
    return {
      success: false,
      message: "Email is required",
    };

  if (!/^.+@.+\..+$/.test(email) || email.length >= 256)
    return {
      success: false,
      message: "Invalid email",
    };

  const password = formData.get("password");
  if (typeof password !== "string")
    return {
      success: false,
      message: "Password is required",
    };

  try {
    const existingUser = await findUserByEmail(email);

    if (!existingUser) {
      return {
        success: false,
        message: "Invalid email or password",
      };
    }

    if (!existingUser.password_hash) {
      return {
        success: false,
        message:
          "This account was created using a social login. Please sign in with Google or GitHub.",
      };
    }

    const passwordMatch = await verifyPasswordHash(
      existingUser.password_hash,
      password,
    );

    if (!passwordMatch) {
      return {
        success: false,
        message: "Invalid email or password",
      };
    }

    const sessionToken = generateSessionToken();
    const session = await createSession(sessionToken, existingUser.id);
    await setSessionTokenCookie(sessionToken, session.expiresAt);

    return {
      success: true,
      message: "Login successful",
    };
  } catch (e) {
    console.error(`Login failed: ${e}`);
    return {
      success: false,
      message: "An unexpected error occurred during login.",
    };
  }
};

export const signUpAction = async (
  _: any,
  formData: FormData,
): Promise<{
  success: boolean;
  message: string;
}> => {
  if (!(await globalPOSTRateLimit())) {
    return {
      success: false,
      message: "Too many requests",
    };
  }

  const email = formData.get("email");
  if (typeof email !== "string")
    return {
      success: false,
      message: "Email is required",
    };

  if (!/^.+@.+\..+$/.test(email) || email.length >= 256)
    return {
      success: false,
      message: "Invalid email",
    };

  const password = formData.get("password");
  if (typeof password !== "string")
    return {
      success: false,
      message: "Password is required",
    };

  const strongPassword = await verifyPasswordStrength(password);
  if (!strongPassword)
    return {
      success: false,
      message: "Weak Password",
    };

  const username = formData.get("username");
  if (typeof username !== "string" || !username)
    return {
      success: false,
      message: "Name is required",
    };

  if (username.includes(" ")) {
    return {
      success: false,
      message: "Username should not contain spaces.",
    };
  }

  const disallowedPrefixes = ["google-", "github-"];
  if (disallowedPrefixes.some((prefix) => username.startsWith(prefix))) {
    return {
      success: false,
      message: "Username cannot start with 'google-' or 'github-'.",
    };
  }
  try {
    const [existingUser] = await db<Pick<User, "email" | "username">>`
      SELECT email, username FROM chat_users
      WHERE email = ${email} OR username = ${username}
      LIMIT 1
    `;

    if (existingUser) {
      if (existingUser.email === email) {
        return {
          success: false,
          message: "Email is already in use",
        };
      }
      if (existingUser.username === username) {
        return {
          success: false,
          message: "Username is already taken",
        };
      }
    }

    const hashedPassword = await hashPassword(password);
    const [insertedUser] = await db<{ id: number }>`
      INSERT INTO chat_users (username, email, password_hash)
      VALUES (${username}, ${email}, ${hashedPassword})
      RETURNING id
    `;

    const userId = insertedUser?.id;
    if (!userId) throw new Error("Failed to retrieve inserted user ID");

    await sendEmail({
      userId,
      email,
    });

    const sessionToken = generateSessionToken();
    const session = await createSession(sessionToken, userId);
    await setSessionTokenCookie(sessionToken, session.expiresAt);

    return {
      success: true,
      message: "Sign up successful",
    };
  } catch (e) {
    return {
      success: false,
      message: `Sign up failed: ${JSON.stringify(e)}`,
    };
  }
};

export const signOutAction = async (): Promise<{
  success: boolean;
  message: string;
}> => {
  if (!(await globalGETRateLimit())) {
    return {
      success: false,
      message: "Too many requests",
    };
  }

  const { session } = await getCurrentSession();
  if (session === null)
    return {
      success: false,
      message: "Not authenticated",
    };

  try {
    await invalidateSession(session.id);
    await deleteSessionTokenCookie();
    return {
      success: true,
      message: "LoggingOut",
    };
  } catch (e) {
    return {
      success: false,
      message: `Error LoggingOut ${e}`,
    };
  }
};

export async function verifyOTPAction(formData: FormData) {
  if (!(await globalPOSTRateLimit())) {
    return {
      success: false,
      message: "Too many requests",
    };
  }

  try {
    const { user } = await getCurrentSession();
    if (!user) return;
    const otpValues = [];
    for (let i = 0; i < 8; i++) {
      otpValues.push(formData.get(`otp[${i}]`) || "");
    }
    const otpValue = otpValues.join("");
    const verificationRequest = await findVerificationRequest(
      user.id,
      otpValue,
    );

    if (!verificationRequest) {
      await deleteUserEmailVerificationRequest(user.id);

      return {
        success: false,
        message: "Invalid or expired verification code",
      };
    }

    if (verificationRequest.expiresAt < new Date()) {
      await deleteUserEmailVerificationRequest(user.id);

      return {
        success: false,
        message: "Verification code has expired",
      };
    }

    await db`UPDATE chat_users SET verified = true WHERE id = ${user.id}`;
    await deleteUserEmailVerificationRequest(user.id);

    return {
      success: true,
      message: "Email verified successfully",
    };
  } catch (error) {
    console.error("OTP Verification Error:", error);
    return {
      success: false,
      message: "An unexpected error occurred",
    };
  }
}

export async function resendOTPAction() {
  if (!(await globalGETRateLimit())) {
    return {
      success: false,
      message: "Rate Limit",
    };
  }

  const { user } = await getCurrentSession();
  if (!user)
    return {
      success: false,
      message: "Account Dosen't exist",
    };
  try {
    await sendEmail({
      userId: user.id,
      email: user.email,
    });

    return {
      success: true,
      message: "New OTP has been sent to your email.",
    };
  } catch {
    return {
      success: false,
      message: "Failed to resend OTP. Please try again.",
    };
  }
}

export async function forgotPasswordAction(_: any, formData: FormData) {
  if (!(await globalPOSTRateLimit())) {
    return {
      success: false,
      message: "Rate Limit",
    };
  }

  const email = formData.get("email") as string;
  if (typeof email !== "string")
    return {
      success: false,
      message: "Email is required",
    };
  if (!/^.+@.+\..+$/.test(email) && email.length < 256)
    return {
      success: false,
      message: "Invalid email",
    };

  const existingUser = await findUserByEmail(email);

  if (!existingUser)
    return {
      success: false,
      message: "User not found",
    };

  try {
    await sendEmail({
      userId: existingUser.id,
      email: existingUser.email,
    });

    return {
      success: true,
      message: "OTP Sent",
    };
  } catch (e) {
    return {
      success: false,
      message: `Error occured ${e}`,
    };
  }
}

export async function verifyOTPForgotPassword(formData: FormData) {
  if (!(await globalPOSTRateLimit())) {
    return {
      success: false,
      message: "Too many requests",
    };
  }

  try {
    const userEmail = formData.get("userEmail") as string;
    if (!userEmail) {
      return {
        success: false,
        message: "User email is missing",
      };
    }

    const user = await findUserByEmail(userEmail);

    if (!user) {
      return {
        success: false,
        message: "User not found",
      };
    }

    const userId = user.id;

    const otpValues = [];
    for (let i = 0; i < 8; i++) {
      otpValues.push((formData.get(`otp[${i}]`) as string) || "");
    }
    const otpValue = otpValues.join("");
    const verificationRequest = await findVerificationRequest(userId, otpValue);

    if (!verificationRequest) {
      await deleteUserEmailVerificationRequest(userId);

      return {
        success: false,
        message: "Invalid or expired verification code",
      };
    }

    if (verificationRequest.expiresAt < new Date()) {
      await deleteUserEmailVerificationRequest(userId);

      return {
        success: false,
        message: "Verification code has expired",
      };
    }

    await deleteUserEmailVerificationRequest(userId);

    return {
      success: true,
      message: "Email verified successfully",
    };
  } catch (error) {
    console.error("OTP Verification Error:", error);
    return {
      success: false,
      message: "An unexpected error occurred",
    };
  }
}

export async function resendOTPForgotPassword(email: string) {
  if (!(await globalPOSTRateLimit())) {
    return {
      success: false,
      message: "Rate Limit",
    };
  }

  try {
    const user = await findUserByEmail(email);

    if (!user) {
      return {
        success: false,
        message: "User not found",
      };
    }

    await sendEmail({
      userId: user.id,
      email: email,
    });

    return {
      success: true,
      message: "New OTP has been sent to your email.",
    };
  } catch {
    return {
      success: false,
      message: "Failed to resend OTP. Please try again.",
    };
  }
}

export async function resetPasswordAction(_: any, formData: FormData) {
  const email = formData.get("email") as string;
  const password = formData.get("password") as string;
  const confirmPassword = formData.get("confirmPassword") as string;

  if (!email || !password || !confirmPassword) {
    return {
      success: false,
      message: "Missing required fields",
    };
  }

  if (password !== confirmPassword) {
    return {
      success: false,
      message: "Passwords don't match",
    };
  }

  try {
    const user = await findUserByEmail(email);

    if (!user) {
      return {
        success: false,
        message: "User not found",
      };
    }

    const strongPassword = await verifyPasswordStrength(password);
    if (!strongPassword)
      return {
        success: false,
        message: "Weak Password",
      };

    const hashedPassword = await hashPassword(password);

    await db`
      UPDATE chat_users SET password_hash = ${hashedPassword} WHERE email = ${email}
    `;

    return {
      success: true,
      message: "Password successfully reset",
    };
  } catch (error) {
    console.error("Error resetting password:", error);
    return {
      success: false,
      message: "An error occurred. Please try again.",
    };
  }
}

export const changeUsernameAction = async (
  _: any,
  formData: FormData,
): Promise<{
  success: boolean;
  message: string;
}> => {
  const username = formData.get("username");
  if (typeof username !== "string")
    return {
      success: false,
      message: "username is required",
    };

  if (username.includes(" ")) {
    return {
      success: false,
      message: "Username should not contain spaces.",
    };
  }

  const disallowedPrefixes = ["google-", "github-"];
  if (disallowedPrefixes.some((prefix) => username.startsWith(prefix))) {
    return {
      success: false,
      message: "Username cannot start with 'google-' or 'github-'.",
    };
  }

  try {
    const { user } = await getCurrentSession();
    if (!user)
      return {
        success: false,
        message: "Not Logged in",
      };

    await db`
      UPDATE chat_users SET username = ${username} WHERE email = ${user.email}
    `;

    revalidatePath("/");
    revalidatePath("/dashboard");

    return {
      success: true,
      message: "Username set",
    };
  } catch (e) {
    if (e instanceof Error && e.message.includes("unique constraint")) {
      return {
        success: false,
        message: "Username already taken",
      };
    }
    return {
      success: false,
      message: `${e}`,
    };
  }
};

export async function uploadFile(fd: FormData) {
  const { session, user } = await getCurrentSession();
  if (session === null)
    return {
      success: false,
      message: "Not Logged in",
    };
  const file = fd.get("file") as File;

  const uploadedFile: UploadFileResult = await utapi.uploadFiles(file);
  if (uploadedFile.error)
    return {
      success: false,
      message: uploadedFile.error.message,
    };
  try {
    await db`
      UPDATE chat_users SET picture = ${uploadedFile.data.ufsUrl} WHERE id = ${user.id}
    `;
  } catch (e) {
    return {
      success: false,
      message: `Error updating image ${e}`,
    };
  }
  return {
    success: true,
    message: uploadedFile.data.ufsUrl,
  };
}

export const addFriendAction = async (_: any, formData: FormData) => {
  if (!(await globalPOSTRateLimit())) {
    return {
      success: false,
      message: "Too many requests",
    };
  }

  const { user } = await getCurrentSession();
  if (!user) {
    return {
      success: false,
      message: "not logged in",
    };
  }
  const receiverEmail = formData.get("friend-email") as string;
  if (typeof receiverEmail !== "string") {
    return {
      success: false,
      message: "Invalid email",
    };
  }
  if (!validateEmail({ email: receiverEmail })) {
    return {
      success: false,
      message: "Invalid email",
    };
  }
  try {
    const friend = await findUserByEmail(receiverEmail);

    if (!friend) {
      return {
        success: false,
        message: "User not found",
      };
    }

    if (friend.id === user.id) {
      return {
        success: false,
        message: "You can't add yourself as a friend",
      };
    }

    const [existingRequest] = await db<Pick<FriendRequest, "status">>`
      SELECT status FROM chat_friend_requests
      WHERE status IN ('pending', 'accepted')
        AND ((requester_id = ${user.id} AND recipient_id = ${friend.id})
          OR (requester_id = ${friend.id} AND recipient_id = ${user.id}))
      LIMIT 1
    `;

    if (existingRequest)
      if (existingRequest.status === "pending") {
        return {
          success: false,
          message: "Friend request already sent",
        };
      } else {
        return {
          success: false,
          message: "You are already friends with this user",
        };
      }
    const channelName = toPusherKey(`private-user:${friend.id}`);
    const eventName = "incoming_friend_request";

    await pusherServer.trigger(channelName, eventName, {
      senderId: user.id,
      senderEmail: user.email,
      senderName: user.username,
      senderImage: user.picture,
    });

    await db`
      INSERT INTO chat_friend_requests (requester_id, recipient_id, status)
      VALUES (${user.id}, ${friend.id}, 'pending')
    `;

    return { success: true, message: "Friend request sent" };
  } catch (_e) {
    return { success: false, message: "unexpected error check Server logs" };
  }
};

export const acceptFriendRequest = async (
  friendRequestId: number,
): Promise<
  | { error: string; message?: undefined }
  | { message: string; error?: undefined }
> => {
  try {
    const sessionUser = await requireAuthenticatedUser();
    const [friendRequest] = await db`
      SELECT id FROM chat_friend_requests
      WHERE requester_id = ${friendRequestId}
        AND recipient_id = ${sessionUser.id}
        AND status = 'pending'
    `;
    if (!friendRequest) return { error: "Friend Request not found" };

    const [friendRequester, user] = await Promise.all([
      findUserWithDevices(friendRequestId),
      findUserWithDevices(sessionUser.id),
    ]);

    if (!friendRequester || !user) {
      return { error: "Could not find users to complete the request." };
    }

    await Promise.all([
      pusherServer.trigger(
        toPusherKey(`private-user:${friendRequestId}`),
        "new_friend",
        user,
      ),
      pusherServer.trigger(
        toPusherKey(`private-user:${sessionUser.id}`),
        "new_friend",
        friendRequester,
      ),
      db`
        UPDATE chat_friend_requests SET status = 'accepted'
        WHERE requester_id = ${friendRequestId}
          AND recipient_id = ${sessionUser.id}
          AND status = 'pending'
      `,
    ]);

    return { message: "Friend request accepted" };
  } catch (e) {
    return { error: `Failed to accept friend request: ${e}` };
  }
};

export const rejectFriendRequest = async (
  friendRequestId: number,
): Promise<
  | { error: string; message?: undefined }
  | { message: string; error?: undefined }
> => {
  try {
    const sessionUser = await requireAuthenticatedUser();
    const [friendRequest] = await db`
      SELECT id FROM chat_friend_requests
      WHERE requester_id = ${friendRequestId}
        AND recipient_id = ${sessionUser.id}
        AND status = 'pending'
    `;
    if (!friendRequest) return { error: "Friend Request not found" };
    await db`
      UPDATE chat_friend_requests SET status = 'declined'
      WHERE requester_id = ${friendRequestId} AND recipient_id = ${sessionUser.id}
    `;

    return { message: "Friend request rejected" };
  } catch (e) {
    return { error: `failed to reject friend request: ${e}` };
  }
};

export const sendMessageAction = async ({
  senderDeviceId,
  receiverId,
  payload,
}: {
  senderDeviceId: number;
  receiverId: number;
  payload: RatchetMessagePayload;
}): Promise<
  | {
      message: string;
      sentMessage: Message;
      error?: undefined;
    }
  | {
      error: string;
      message?: undefined;
      sentMessage?: undefined;
    }
  | undefined
> => {
  try {
    if (!(await globalPOSTRateLimit())) {
      return { error: "Too many requests" };
    }

    const sender = await requireAuthenticatedUser();
    await getOwnedDeviceOrThrow(sender.id, senderDeviceId);

    if (
      !isRatchetMessagePayload(payload) ||
      !Object.values(payload.recipients).every(isRatchetRecipientPayload)
    ) {
      return { error: "Only end-to-end encrypted messages are accepted." };
    }

    if (payload.senderDeviceId !== senderDeviceId) {
      return { error: "Sender device mismatch." };
    }

    const serializedPayload = JSON.stringify(payload);
    if (serializedPayload.length > MAX_MESSAGE_PAYLOAD_LENGTH) {
      return { error: "Message is too large." };
    }

    const canMessage = await areUsersFriends(sender.id, receiverId);
    if (!canMessage) {
      return { error: "You can only message accepted contacts." };
    }

    const allAllowedDevices = await db<{ id: number }>`
      SELECT id FROM chat_devices WHERE user_id IN (${sender.id}, ${receiverId})
    `;

    const allowedDeviceIds = new Set(
      allAllowedDevices.map((device) => device.id),
    );
    const recipientDeviceIds = Object.keys(payload.recipients).map((id) =>
      Number.parseInt(id, 10),
    );

    if (
      recipientDeviceIds.length === 0 ||
      recipientDeviceIds.some(
        (deviceId) =>
          !Number.isInteger(deviceId) || !allowedDeviceIds.has(deviceId),
      )
    ) {
      return { error: "Message recipients are invalid." };
    }

    const [messageRow] = await db<MessageRow>`
      INSERT INTO chat_messages
        (sender_id, recipient_id, content, protocol_version, created_at)
      VALUES (${sender.id}, ${receiverId}, ${serializedPayload}, 2, ${new Date()})
      RETURNING *
    `;
    const insertedMessage = toMessage(messageRow);

    const receiver = await findUserById(receiverId);

    if (!receiver) {
      return { error: "Receiver not found." };
    }

    const chatPusherPayload = {
      ...insertedMessage,
      senderName: sender.username,
      senderImage: sender.picture,
    };

    const chatId = chatHrefConstructor(sender.id, receiverId);
    const notificationEvents = [
      pusherServer.trigger(
        toPusherKey(`private-chat:${chatId}`),
        "incoming-message",
        chatPusherPayload,
      ),
      pusherServer.trigger(
        toPusherKey(`private-user:${receiverId}`),
        "new_message_notification",
        {
          chatId,
          contactId: sender.id,
          contactName: sender.username,
          contactImage: sender.picture,
          message: chatPusherPayload,
        },
      ),
    ];

    if (sender.id !== receiverId) {
      notificationEvents.push(
        pusherServer.trigger(
          toPusherKey(`private-user:${sender.id}`),
          "new_message_notification",
          {
            chatId,
            contactId: receiver.id,
            contactName: receiver.username,
            contactImage: receiver.picture,
            message: chatPusherPayload,
          },
        ),
      );
    }

    await Promise.all(notificationEvents);

    return { message: "Message sent", sentMessage: insertedMessage };
  } catch (e) {
    return { error: `Failed to send message: ${e}` };
  }
};

type SignedPreKeyInput = {
  keyId: number;
  publicKey: string;
  kemPublicKey: string;
  signature: string;
};

type OneTimePreKeyInput = {
  keyId: number;
  publicKey: string;
};

type PublishKeyBundleInput = {
  devicePublicKey: string;
  identitySigningPublicKey: string;
  deviceName: string;
  signedPreKey: SignedPreKeyInput;
  oneTimePreKeys: OneTimePreKeyInput[];
  passkeyCertificate?: PasskeyProof;
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

const MAX_MESSAGE_PAYLOAD_LENGTH = 1024 * 1024;
const MAX_ONE_TIME_PREKEYS_PER_UPLOAD = 100;
const MAX_DEVICE_NAME_LENGTH = 100;

function isValidNumericKeyId(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 0x7fffffff
  );
}

/** True if `value` is base64 that decodes to exactly `byteLength` bytes. */
function isBase64OfLength(value: unknown, byteLength: number) {
  if (
    !isNonEmptyString(value) ||
    value.length > Math.ceil(byteLength / 3) * 4
  ) {
    return false;
  }
  try {
    return decodeBase64(value).length === byteLength;
  } catch {
    return false;
  }
}

function isPublicKey(value: unknown) {
  return isBase64OfLength(value, 32);
}

function isValidDeviceName(value: unknown): value is string {
  return (
    isNonEmptyString(value) &&
    value.trim().length > 0 &&
    value.length <= MAX_DEVICE_NAME_LENGTH
  );
}

function validateSignedPreKeyInput(value: SignedPreKeyInput) {
  return (
    typeof value === "object" &&
    value !== null &&
    isValidNumericKeyId(value.keyId) &&
    isPublicKey(value.publicKey) &&
    isBase64OfLength(value.kemPublicKey, 1184) &&
    isBase64OfLength(value.signature, 64)
  );
}

/** Refuses to publish a pre-key that senders would have to reject. */
function hasValidPreKeySignature(
  devicePublicKey: string,
  identitySigningPublicKey: string,
  signedPreKey: SignedPreKeyInput,
) {
  try {
    return verifySignedPreKey(
      decodeBase64(identitySigningPublicKey),
      decodeBase64(devicePublicKey),
      decodeBase64(signedPreKey.publicKey),
      decodeBase64(signedPreKey.kemPublicKey),
      decodeBase64(signedPreKey.signature),
    );
  } catch {
    return false;
  }
}

function validateOneTimePreKeyInput(value: OneTimePreKeyInput) {
  return (
    typeof value === "object" &&
    value !== null &&
    isValidNumericKeyId(value.keyId) &&
    isPublicKey(value.publicKey)
  );
}

function validateOneTimePreKeyBatch(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length <= MAX_ONE_TIME_PREKEYS_PER_UPLOAD &&
    value.every(validateOneTimePreKeyInput)
  );
}

export async function publishKeyBundleAction(
  input: PublishKeyBundleInput,
): Promise<ActionResult & { deviceId?: number }> {
  if (!(await globalPOSTRateLimit())) {
    return { success: false, message: "Too many requests" };
  }

  try {
    const user = await requireAuthenticatedUser();

    if (
      !isPublicKey(input.devicePublicKey) ||
      !isPublicKey(input.identitySigningPublicKey) ||
      !isValidDeviceName(input.deviceName) ||
      !validateSignedPreKeyInput(input.signedPreKey) ||
      !validateOneTimePreKeyBatch(input.oneTimePreKeys)
    ) {
      return { success: false, message: "Invalid key bundle payload." };
    }

    if (
      !hasValidPreKeySignature(
        input.devicePublicKey,
        input.identitySigningPublicKey,
        input.signedPreKey,
      )
    ) {
      return { success: false, message: "Invalid signed pre-key signature." };
    }

    let passkeyCertificate: string | null = null;
    if (input.passkeyCertificate) {
      // Contacts check this themselves; this only refuses to store junk.
      const origin = (await headers()).get("origin");
      const serialized = JSON.stringify(input.passkeyCertificate);
      const certificate = parseCertificate(serialized);
      const keys = {
        userId: user.id,
        identitySigningKey: input.identitySigningPublicKey,
        identityDHKey: input.devicePublicKey,
      };
      if (
        !certificate ||
        !("deviceSignature" in certificate
          ? verifyVouch(certificate, keys)
          : origin !== null &&
            verifyCertificate(certificate, keys, {
              origin,
              rpId: new URL(origin).hostname,
            }))
      ) {
        return { success: false, message: "Invalid passkey signature." };
      }
      passkeyCertificate = serialized;
    }

    const deviceId = await db.transaction(async (sql) => {
      const [device] = await sql<{ id: number }>`
        INSERT INTO chat_devices AS d
          (user_id, public_key, identity_signing_public_key, name, passkey_certificate)
        VALUES (
          ${user.id},
          ${input.devicePublicKey},
          ${input.identitySigningPublicKey},
          ${input.deviceName},
          ${passkeyCertificate}
        )
        ON CONFLICT (user_id, public_key) DO UPDATE SET
          identity_signing_public_key = excluded.identity_signing_public_key,
          name = excluded.name,
          passkey_certificate = COALESCE(excluded.passkey_certificate, d.passkey_certificate)
        RETURNING id
      `;

      await sql`
        UPDATE chat_device_signed_prekeys SET is_active = false WHERE device_id = ${device.id}
      `;
      await sql`DELETE FROM chat_device_one_time_prekeys WHERE device_id = ${device.id}`;
      await insertSignedPreKey(sql, device.id, input.signedPreKey);
      await insertOneTimePreKeys(sql, device.id, input.oneTimePreKeys);

      return device.id;
    });

    return {
      success: true,
      message: "Key bundle published.",
      deviceId,
    };
  } catch (error) {
    return {
      success: false,
      message: `Failed to publish key bundle: ${error}`,
    };
  }
}

export async function fetchKeyBundleAction(targetDeviceId: number): Promise<{
  success: boolean;
  bundle?: {
    identityDHKey: string;
    identitySigningKey: string;
    signedPreKey: {
      keyId: number;
      publicKey: string;
      kemPublicKey: string;
      signature: string;
    };
    oneTimePreKey?: { keyId: number; publicKey: string };
  };
  error?: string;
}> {
  if (!(await globalPOSTRateLimit())) {
    return { success: false, error: "Too many requests" };
  }

  try {
    const user = await requireAuthenticatedUser();
    const [targetDevice] = await db<DeviceRow>`
      SELECT * FROM chat_devices WHERE id = ${targetDeviceId}
    `;

    if (!targetDevice) {
      return { success: false, error: "Target device not found." };
    }

    const allowed =
      targetDevice.user_id === user.id ||
      (await areUsersFriends(user.id, targetDevice.user_id));

    if (!allowed) {
      return {
        success: false,
        error: "You are not allowed to fetch this key bundle.",
      };
    }

    const activeSignedPreKey = await findActiveSignedPreKey(targetDeviceId);

    if (!activeSignedPreKey?.kem_public_key) {
      return {
        success: false,
        error:
          "The other device needs to open the app once to update its keys.",
      };
    }

    const [oneTimePreKey] = await db<{ keyId: number; publicKey: string }>`
      DELETE FROM chat_device_one_time_prekeys
      WHERE id = (
        SELECT id
        FROM chat_device_one_time_prekeys
        WHERE device_id = ${targetDeviceId}
        ORDER BY created_at ASC
        LIMIT 1
      )
      RETURNING key_id AS "keyId", public_key AS "publicKey"
    `;

    return {
      success: true,
      bundle: {
        identityDHKey: targetDevice.public_key,
        identitySigningKey: targetDevice.identity_signing_public_key,
        signedPreKey: {
          keyId: activeSignedPreKey.key_id,
          publicKey: activeSignedPreKey.public_key,
          kemPublicKey: activeSignedPreKey.kem_public_key,
          signature: activeSignedPreKey.signature,
        },
        ...(oneTimePreKey ? { oneTimePreKey } : {}),
      },
    };
  } catch (error) {
    return { success: false, error: `Failed to fetch key bundle: ${error}` };
  }
}

export async function refillOneTimePreKeysAction(
  deviceId: number,
  keys: OneTimePreKeyInput[],
) {
  if (!(await globalPOSTRateLimit())) {
    return { success: false, message: "Too many requests" };
  }

  try {
    const user = await requireAuthenticatedUser();
    await getOwnedDeviceOrThrow(user.id, deviceId);

    if (!validateOneTimePreKeyBatch(keys) || keys.length === 0) {
      return { success: false, message: "Invalid one-time pre-key payload." };
    }

    await insertOneTimePreKeys(db, deviceId, keys);

    return { success: true, message: "One-time pre-keys uploaded." };
  } catch (error) {
    return {
      success: false,
      message: `Failed to refill one-time pre-keys: ${error}`,
    };
  }
}

export async function rotateSignedPreKeyAction(input: {
  deviceId: number;
  signedPreKey: SignedPreKeyInput;
}) {
  if (!(await globalPOSTRateLimit())) {
    return { success: false, message: "Too many requests" };
  }

  try {
    const user = await requireAuthenticatedUser();
    const device = await getOwnedDeviceOrThrow(user.id, input.deviceId);

    if (!validateSignedPreKeyInput(input.signedPreKey)) {
      return { success: false, message: "Invalid signed pre-key payload." };
    }

    if (
      !hasValidPreKeySignature(
        device.publicKey,
        device.identitySigningPublicKey,
        input.signedPreKey,
      )
    ) {
      return { success: false, message: "Invalid signed pre-key signature." };
    }

    await db.transaction(async (sql) => {
      await sql`
        UPDATE chat_device_signed_prekeys SET is_active = false
        WHERE device_id = ${input.deviceId} AND is_active
      `;
      await insertSignedPreKey(sql, input.deviceId, input.signedPreKey);
    });

    return { success: true, message: "Signed pre-key rotated." };
  } catch (error) {
    return {
      success: false,
      message: `Failed to rotate signed pre-key: ${error}`,
    };
  }
}

export async function getCurrentDeviceStateAction(deviceId: number): Promise<{
  success: boolean;
  device?: {
    id: number;
    publicKey: string;
    identitySigningPublicKey: string;
  };
  activeSignedPreKey?: {
    keyId: number;
    publicKey: string;
    kemPublicKey: string;
    signature: string;
    createdAt: string;
  } | null;
  oneTimePreKeyCount?: number;
  error?: string;
}> {
  if (!(await globalGETRateLimit())) {
    return { success: false, error: "Too many requests" };
  }

  try {
    const user = await requireAuthenticatedUser();
    const device = await getOwnedDeviceOrThrow(user.id, deviceId);
    const activeSignedPreKey = await findActiveSignedPreKey(deviceId);

    const [{ count }] = await db<{ count: number }>`
      SELECT count(*)::int AS count
      FROM chat_device_one_time_prekeys
      WHERE device_id = ${deviceId}
    `;

    return {
      success: true,
      device: {
        id: device.id,
        publicKey: device.publicKey,
        identitySigningPublicKey: device.identitySigningPublicKey,
      },
      activeSignedPreKey: activeSignedPreKey
        ? {
            keyId: activeSignedPreKey.key_id,
            publicKey: activeSignedPreKey.public_key,
            kemPublicKey: activeSignedPreKey.kem_public_key,
            signature: activeSignedPreKey.signature,
            createdAt: activeSignedPreKey.created_at.toISOString(),
          }
        : null,
      oneTimePreKeyCount: count,
    };
  } catch (error) {
    return { success: false, error: `Failed to load device state: ${error}` };
  }
}

const MESSAGES_PER_PAGE = 50;

export async function getPaginatedMessages(
  chatId: string,
  cursor: string | null,
): Promise<{ messages: Message[]; nextCursor: string | null }> {
  const { user } = await getCurrentSession();
  if (!user) {
    throw new Error("Not authenticated");
  }

  const [userId1, userId2] = chatId.split("--").map(Number);
  if (user.id !== userId1 && user.id !== userId2) {
    throw new Error("You are not allowed to access this chat.");
  }
  const chatPartnerId = user.id === userId1 ? userId2 : userId1;

  const canAccessChat = await areUsersFriends(user.id, chatPartnerId);
  if (!canAccessChat) {
    throw new Error("You are not allowed to access this chat.");
  }

  const before = cursor ? new Date(cursor) : null;
  const rows = await db<MessageRow>`
    SELECT * FROM chat_messages
    WHERE ((sender_id = ${user.id} AND recipient_id = ${chatPartnerId})
        OR (sender_id = ${chatPartnerId} AND recipient_id = ${user.id}))
      AND (${before}::timestamptz IS NULL OR created_at < ${before})
    ORDER BY created_at DESC
    LIMIT ${MESSAGES_PER_PAGE}
  `;
  const fetchedMessages = rows.map(toMessage);

  let nextCursor: string | null = null;
  if (fetchedMessages.length === MESSAGES_PER_PAGE) {
    nextCursor = fetchedMessages[MESSAGES_PER_PAGE - 1].createdAt.toISOString();
  }

  return { messages: fetchedMessages, nextCursor };
}

/** Current devices of both people in a chat, so open pages don't go stale. */
export async function getChatDevicesAction(contactId: number): Promise<{
  own: PublicDeviceInfo[];
  contact: PublicDeviceInfo[];
} | null> {
  if (!(await globalGETRateLimit())) {
    return null;
  }

  try {
    const user = await requireAuthenticatedUser();
    if (!(await areUsersFriends(user.id, contactId))) {
      return null;
    }

    const rows = await db<DeviceRow>`
      SELECT * FROM chat_devices WHERE user_id IN (${user.id}, ${contactId})
    `;
    const current = rows.map(toDevice).map(toPublicDevice);

    return {
      own: current.filter((device) => device.userId === user.id),
      contact: current.filter((device) => device.userId === contactId),
    };
  } catch {
    return null;
  }
}

/** What a new device needs in order to be signed by the account's passkey. */
export async function getPasskeySetupAction(): Promise<{
  userId: number;
  username: string;
  passkeyPublicKeys: string[];
  devices: PublicDeviceInfo[];
} | null> {
  if (!(await globalGETRateLimit())) {
    return null;
  }

  try {
    const user = await requireAuthenticatedUser();
    const rows = await db<DeviceRow>`
      SELECT * FROM chat_devices WHERE user_id = ${user.id}
    `;
    const owned = rows.map(toDevice);
    const keys = owned
      .map((device) => parseCertificate(device.passkeyCertificate))
      .map((certificate) => certificate?.passkeyPublicKey)
      .filter((key): key is string => Boolean(key));

    return {
      userId: user.id,
      username: user.username,
      passkeyPublicKeys: [...new Set(keys)],
      devices: owned.map(toPublicDevice),
    };
  } catch {
    return null;
  }
}
