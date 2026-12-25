"use client";

import { useActionState } from "react";
import { setNewPassword, type AuthState } from "@/lib/actions/auth";
import { AuthCard, Notice, PasswordField, SubmitButton } from "@/components/auth/auth-ui";

export function ResetPasswordForm({ email }: { email: string }) {
  const [state, formAction] = useActionState<AuthState, FormData>(setNewPassword, null);
  return (
    <AuthCard title="Choose a new password" description={`For ${email}.`}>
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <form action={formAction} className="space-y-3.5">
        <PasswordField label="New password" isNew />
        <SubmitButton label="Save password" />
      </form>
    </AuthCard>
  );
}
