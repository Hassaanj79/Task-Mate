"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Mail } from "lucide-react";
import { requestPasswordReset, type ResetState } from "@/lib/actions/auth";
import { AuthCard, AuthField, Notice, SubmitButton } from "@/components/auth/auth-ui";

export function ForgotPasswordForm() {
  const [state, formAction] = useActionState<ResetState, FormData>(requestPasswordReset, null);
  return (
    <AuthCard
      title="Reset your password"
      description="Enter your email and we'll send you a link to choose a new one."
    >
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.sent ? (
        <Notice tone="info">
          If an account uses that address, a reset link is on its way. It can take a
          minute; check your spam folder too.
        </Notice>
      ) : (
        <form action={formAction} className="space-y-3.5">
          <AuthField
            label="Email"
            name="email"
            type="email"
            required
            icon={<Mail className="size-[17px]" />}
            placeholder="you@company.com"
            autoComplete="email"
          />
          <SubmitButton label="Send reset link" />
        </form>
      )}
      <p className="text-center text-sm">
        <Link href="/login" className="font-semibold text-primary">
          Back to log in
        </Link>
      </p>
    </AuthCard>
  );
}
