/** Rows as the tables in `migrations` have them. */
export interface UserRow {
  id: number;
  username: string;
  email: string;
  password_hash: string | null;
  google_id: string | null;
  github_id: string | null;
  verified: boolean;
  picture: string | null;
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

export interface SignedPreKeyRow {
  id: number;
  device_id: number;
  key_id: number;
  public_key: string;
  signature: string;
  kem_public_key: string;
  is_active: boolean;
  created_at: Date;
}

export interface MessageRow {
  id: number;
  sender_id: number;
  recipient_id: number;
  content: string;
  protocol_version: number;
  client_message_id: string | null;
  created_at: Date;
}
