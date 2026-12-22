import {
  ApiError,
  type ChatTransport,
  type Friend,
  type FriendRequestInfo,
  type Message,
  type PublicDeviceInfo,
  type PublishKeyBundleInput,
  type SafeUser,
} from "@chat/core/types";

export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN as string;

async function request<T>(method: "GET" | "POST" | "DELETE", path: string, data?: unknown) {
  const isForm = data instanceof FormData;
  let response: Response;
  let result: unknown;
  try {
    response = await fetch(API_ORIGIN + path, {
      method,
      credentials: "include",
      headers: data !== undefined && !isForm ? { "Content-Type": "application/json" } : undefined,
      // Callers give no data with GET.
      // oxlint-disable-next-line unicorn/no-invalid-fetch-options
      body: data === undefined ? undefined : isForm ? data : JSON.stringify(data),
      signal: AbortSignal.timeout(30_000),
    });
    result = await response.json();
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  if (!response.ok) {
    const error = (result as { error?: unknown } | null)?.error;
    throw new ApiError(
      response.status,
      typeof error === "string" ? error : "Something went wrong.",
    );
  }
  return result as T;
}

const get = <T>(path: string) => request<T>("GET", path);
const post = <T = { message: string }>(path: string, data: unknown = {}) =>
  request<T>("POST", path, data);

export const api = {
  me: () => get<SafeUser>("/me"),
  login: (email: string, password: string) => post("/auth/login", { email, password }),
  signup: (email: string, username: string, password: string) =>
    post("/auth/signup", { email, username, password }),
  logout: () => post("/auth/logout"),
  verifyEmail: (code: string) => post("/auth/verify", { code }),
  resendVerification: () => post("/auth/verify/resend"),
  forgotPassword: (email: string) => post("/auth/password/forgot", { email }),
  resendReset: (email: string) => post("/auth/password/resend", { email }),
  verifyReset: (email: string, code: string) =>
    post<{ token: string; message: string }>("/auth/password/verify", {
      email,
      code,
    }),
  resetPassword: (token: string, password: string) =>
    post("/auth/password/reset", { token, password }),
  setUsername: (username: string) => post("/me/username", { username }),
  setPicture(file: File) {
    const form = new FormData();
    form.set("file", file);
    return post("/me/picture", form);
  },

  friends: () => get<Friend[]>("/friends"),
  friendRequests: () => get<FriendRequestInfo[]>("/friends/requests"),
  addFriend: (email: string) => post("/friends/requests", { email }),
  answerRequest: (id: number, answer: "accept" | "reject") =>
    post(`/friends/requests/${id}/${answer}`),

  messages: (contactId: number, before?: number) =>
    get<{ messages: Message[]; hasMore: boolean }>(
      `/messages?with=${contactId}${before ? `&before=${before}` : ""}`,
    ),

  devices: () => get<{ devices: PublicDeviceInfo[]; passkeyPublicKeys: string[] }>("/devices"),
  publishDevice: (input: PublishKeyBundleInput) =>
    post<{ deviceId: number; syncFrom: number }>("/devices", input),
};

export const transport: ChatTransport = {
  fetchKeyBundle: (id) => post(`/devices/${id}/bundle`),
  getChatDevices: (contactId) => get(`/devices/with/${contactId}`),
  getDeviceState: (id) => get(`/devices/${id}/state`),
  addOneTimePreKeys: async (id, keys) => {
    await post(`/devices/${id}/one-time-keys`, { keys });
  },
  rotateSignedPreKey: async (id, key) => {
    await post(`/devices/${id}/signed-pre-key`, key);
  },
  sendMessage: (input) => post("/messages", input),
  sendMessages: (inputs) => post("/messages/batch", { messages: inputs }),
  syncMessages: (after, exceptDevice) =>
    get(`/messages/sync?after=${after}${exceptDevice ? `&except=${exceptDevice}` : ""}`),
};
