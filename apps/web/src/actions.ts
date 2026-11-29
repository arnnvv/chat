import { api } from "@/api";
import { refreshFriends } from "@/chat";
import type { ActionResult } from "@/lib/formComtrol";
import { forgetUser } from "@/session";

// These tell the forms what happened. The API makes every decision itself.

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

async function attempt(
  task: () => Promise<{ message: string }>,
): Promise<ActionResult> {
  try {
    return { success: true, message: (await task()).message };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Something went wrong.",
    };
  }
}

async function attemptAsUser(task: () => Promise<{ message: string }>) {
  const result = await attempt(task);
  forgetUser();
  return result;
}

export const logInAction = (_: unknown, form: FormData) =>
  attemptAsUser(() => api.login(text(form, "email"), text(form, "password")));

export const signUpAction = (_: unknown, form: FormData) =>
  attemptAsUser(() =>
    api.signup(
      text(form, "email"),
      text(form, "username"),
      text(form, "password"),
    ),
  );

export const signOutAction = () => attemptAsUser(api.logout);

export const changeUsernameAction = (_: unknown, form: FormData) =>
  attemptAsUser(() => api.setUsername(text(form, "username")));

export const uploadFile = (form: FormData) => {
  const file = form.get("file");
  return attemptAsUser(() =>
    file instanceof File
      ? api.setPicture(file)
      : Promise.reject(new Error("Pick an image.")),
  );
};

const otp = (form: FormData) =>
  Array.from({ length: 8 }, (_, i) => text(form, `otp[${i}]`)).join("");

export const verifyOTPAction = (form: FormData) =>
  attemptAsUser(() => api.verifyEmail(otp(form)));

export const resendOTPAction = () => attempt(api.resendVerification);

export const forgotPasswordAction = (_: unknown, form: FormData) =>
  attempt(() => api.forgotPassword(text(form, "email")));

export const resendOTPForgotPassword = (email: string) =>
  attempt(() => api.resendReset(email));

// Proof that the code was entered. Only ever in memory, never in a URL.
let reset: { email: string; token: string } | null = null;

export const hasResetFor = (email: string) => reset?.email === email;

export const verifyOTPForgotPassword = (form: FormData) =>
  attempt(async () => {
    const email = text(form, "userEmail");
    const { token, message } = await api.verifyReset(email, otp(form));
    reset = { email, token };
    return { message };
  });

export const resetPasswordAction = (_: unknown, form: FormData) =>
  attempt(async () => {
    if (text(form, "password") !== text(form, "confirmPassword")) {
      throw new Error("Passwords don't match");
    }
    if (reset?.email !== text(form, "email")) {
      throw new Error("Please request a new code.");
    }
    const result = await api.resetPassword(reset.token, text(form, "password"));
    reset = null;
    return result;
  });

export const addFriendAction = (_: unknown, form: FormData) =>
  attempt(() => api.addFriend(text(form, "friend-email")));

async function answer(id: number, value: "accept" | "reject") {
  const result = await attempt(() => api.answerRequest(id, value));
  await refreshFriends();
  return result.success
    ? { message: result.message }
    : { error: result.message };
}

export const acceptFriendRequest = (id: number) => answer(id, "accept");
export const rejectFriendRequest = (id: number) => answer(id, "reject");
