export interface User {
  id: number;
  username: string;
  email: string;
  password_hash: string | null;
  googleId: string | null;
  githubId: string | null;
  verified: boolean;
  picture: string | null;
}

export interface Device {
  id: number;
  userId: number;
  publicKey: string;
  identitySigningPublicKey: string;
  name: string;
  passkeyCertificate: string | null;
  createdAt: Date;
}

export interface Session {
  id: string;
  userId: number;
  expiresAt: Date;
}

export interface EmailVerificationRequest {
  id: number;
  userId: number;
  email: string;
  code: string;
  expiresAt: Date;
}

export interface FriendRequest {
  id: number;
  requesterId: number;
  recipientId: number;
  status: "pending" | "accepted" | "declined";
  createdAt: Date;
  updatedAt: Date;
}

export interface Message {
  id: number;
  senderId: number;
  recipientId: number;
  content: string;
  protocolVersion: number;
  createdAt: Date;
}

/** Rows as the tables in schema.sql have them. */
export interface UserRow extends Omit<User, "googleId" | "githubId"> {
  google_id: string | null;
  github_id: string | null;
}

export interface DeviceRow {
  id: number;
  user_id: number;
  public_key: string;
  identity_signing_public_key: string;
  name: string;
  passkey_certificate: string | null;
  created_at: Date;
}

export interface FriendRequestRow {
  id: number;
  requester_id: number;
  recipient_id: number;
  status: FriendRequest["status"];
  created_at: Date;
  updated_at: Date;
}

export interface MessageRow {
  id: number;
  sender_id: number;
  recipient_id: number;
  content: string;
  protocol_version: number;
  created_at: Date;
}

export interface SignedPreKeyRow {
  key_id: number;
  public_key: string;
  kem_public_key: string;
  signature: string;
  created_at: Date;
}

export const toUser = (row: UserRow): User => ({
  id: row.id,
  username: row.username,
  email: row.email,
  password_hash: row.password_hash,
  googleId: row.google_id,
  githubId: row.github_id,
  verified: row.verified,
  picture: row.picture,
});

export const toDevice = (row: DeviceRow): Device => ({
  id: row.id,
  userId: row.user_id,
  publicKey: row.public_key,
  identitySigningPublicKey: row.identity_signing_public_key,
  name: row.name,
  passkeyCertificate: row.passkey_certificate,
  createdAt: row.created_at,
});

export const toFriendRequest = (row: FriendRequestRow): FriendRequest => ({
  id: row.id,
  requesterId: row.requester_id,
  recipientId: row.recipient_id,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const toMessage = (row: MessageRow): Message => ({
  id: row.id,
  senderId: row.sender_id,
  recipientId: row.recipient_id,
  content: row.content,
  protocolVersion: row.protocol_version,
  createdAt: row.created_at,
});
