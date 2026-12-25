"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { pathFromEmailLink, safePath } from "@/lib/safe-path";
import { requestOrigin } from "@/lib/site-url";

export type AuthState = { error: string } | null;

export async function signInWithPassword(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const redirectTo = safePath(formData.get("redirect"));

  if (!email || !password) return { error: "Email and password are required." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message };

  redirect(redirectTo);
}

export async function signUpWithPassword(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const fullName = String(formData.get("full_name") ?? "").trim();
  const redirectTo = safePath(formData.get("redirect"));

  if (!email || !password) return { error: "Email and password are required." };
  if (password.length < 6)
    return { error: "Password must be at least 6 characters." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName || null },
      // After email confirmation, land back on wherever they came from
      // (e.g. an /invite/[token] page) so they can join the inviting org.
      emailRedirectTo: `${await requestOrigin()}/auth/callback?next=${encodeURIComponent(redirectTo)}`,
    },
  });
  // Supabase hides why the database refused; ours refuses uninvited people.
  if (error && /database error saving new user/i.test(error.message))
    return {
      error:
        "Sign-up is by invitation only. Ask a workspace admin to invite this exact email address.",
    };
  if (error) return { error: error.message };

  // If email confirmation is required there is no session yet — preserve the
  // destination so the post-confirm sign-in returns to the invite.
  if (!data.session) {
    redirect(`/login?check_email=1&redirect=${encodeURIComponent(redirectTo)}`);
  }

  redirect(redirectTo);
}

export type ResetState = { error?: string; sent?: boolean } | null;

export async function requestPasswordReset(
  _prev: ResetState,
  formData: FormData,
): Promise<ResetState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Enter your email address." };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${await requestOrigin()}/auth/callback?next=/reset-password`,
  });
  // Supabase doesn't say whether the account exists, and neither do we.
  if (error) return { error: error.message };
  return { sent: true };
}

export async function setNewPassword(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const password = String(formData.get("password") ?? "");
  if (password.length < 6)
    return { error: "Password must be at least 6 characters." };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };
  // Whoever knew the old password shouldn't stay signed in elsewhere.
  await supabase.auth.signOut({ scope: "others" });
  redirect("/");
}

export type ConfirmState = { error?: string; message?: string } | null;

const LINK_TYPES = ["email", "invite", "recovery", "email_change"] as const;

// The button on /auth/confirm.
export async function confirmEmailLink(
  _prev: ConfirmState,
  formData: FormData,
): Promise<ConfirmState> {
  const token_hash = String(formData.get("token_hash") ?? "");
  const type = LINK_TYPES.find((t) => t === formData.get("type"));
  if (!token_hash || !type) return { error: "This link is incomplete." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash, type });
  if (error) return { error: "This link has expired or was already used." };
  // Changing an address can need both the old and the new one to confirm.
  if (!data.session)
    return { message: "Confirmed. Now open the link we sent to your other email address." };

  redirect(pathFromEmailLink(formData.get("next")));
}

export async function signInWithGoogle(formData: FormData) {
  const redirectTo = safePath(formData.get("redirect"));
  const supabase = await createClient();
  const origin = await requestOrigin();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(redirectTo)}`,
    },
  });
  if (error) redirect(`/login?error=${encodeURIComponent(error.message)}`);
  if (data.url) redirect(data.url);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
