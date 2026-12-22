/** The API contract shared by the browser client and the server. */
import type { PasskeyProof } from "@chat/core/passkey";
import type { RatchetMessagePayload } from "@chat/core/wire-format";

export interface PublicDeviceInfo {
  id: number;
  userId: number;
  publicKey: string;
  identitySigningPublicKey: string;
  name: string;
  passkeyCertificate?: string | null;
}

export interface SafeUser {
  id: number;
  username: string;
  email: string;
  verified: boolean;
  picture: string | null;
}

export interface Message {
  id: number;
  senderId: number;
  recipientId: number;
  content: string;
  clientMessageId: string | null;
  /** ISO 8601. */
  createdAt: string;
}

export interface Friend extends SafeUser {
  lastMessage: Message | null;
}

export interface FriendRequestInfo {
  id: number;
  username: string;
  email: string;
  picture: string | null;
}

export interface SignedPreKeyInput {
  keyId: number;
  publicKey: string;
  kemPublicKey: string;
  signature: string;
}

export interface OneTimePreKeyInput {
  keyId: number;
  publicKey: string;
}

export interface PublishKeyBundleInput {
  devicePublicKey: string;
  identitySigningPublicKey: string;
  deviceName: string;
  signedPreKey: SignedPreKeyInput;
  oneTimePreKeys: OneTimePreKeyInput[];
  passkeyCertificate?: PasskeyProof;
}

export interface KeyBundleResponse {
  identityDHKey: string;
  identitySigningKey: string;
  signedPreKey: SignedPreKeyInput;
  oneTimePreKey?: OneTimePreKeyInput;
}

export interface DeviceStateResponse {
  device: {
    id: number;
    publicKey: string;
    identitySigningPublicKey: string;
  };
  activeSignedPreKey: (SignedPreKeyInput & { createdAt: string }) | null;
  oneTimePreKeyCount: number;
}

export interface SendMessageInput {
  clientMessageId: string;
  senderDeviceId: number;
  receiverId: number;
  payload: RatchetMessagePayload;
}

export const SEND_BATCH_LIMIT = 8;
export const SEND_BATCH_BYTES = 2 * 1024 * 1024;

export type SendMessageResult =
  | { message: Message }
  | { error: string; status: 400 | 403 | 413 | 429 | 502 };

export interface ChatDevices {
  own: PublicDeviceInfo[];
  contact: PublicDeviceInfo[];
}

/** What the crypto engine needs from a server. Implementations throw ApiError. */
export interface ChatTransport {
  fetchKeyBundle(deviceId: number): Promise<KeyBundleResponse>;
  getChatDevices(contactId: number): Promise<ChatDevices>;
  getDeviceState(deviceId: number): Promise<DeviceStateResponse>;
  addOneTimePreKeys(deviceId: number, keys: OneTimePreKeyInput[]): Promise<void>;
  rotateSignedPreKey(deviceId: number, key: SignedPreKeyInput): Promise<void>;
  sendMessage(input: SendMessageInput): Promise<Message>;
  sendMessages?(inputs: SendMessageInput[]): Promise<SendMessageResult[]>;
  /** Leaves out what `exceptDevice` sent, but counts it towards `cursor`. */
  syncMessages(
    after: number,
    exceptDevice?: number,
  ): Promise<{ messages: Message[]; cursor: number; done: boolean }>;
}

/** `status` is 0 when the server could not be reached. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }

  /** The server understood and refused, so retrying the same thing is futile. */
  get permanent() {
    return this.status >= 400 && this.status < 500 && ![401, 408, 425, 429].includes(this.status);
  }
}

/** Sorted numerically: the default sort would order 10 before 9. */
export function chatIdFor(a: number, b: number) {
  return `${Math.min(a, b)}--${Math.max(a, b)}`;
}
