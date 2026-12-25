"use client";

import { useActionState } from "react";
import Link from "next/link";
import { confirmEmailLink, type ConfirmState } from "@/lib/actions/auth";
import { Notice, SubmitButton } from "@/components/auth/auth-ui";

export function ConfirmForm({
  tokenHash,
  type,
  next,
  button,
}: {
  tokenHash: string;
  type: string;
  next: string;
  button: string;
}) {
  const [state, formAction] = useActionState<ConfirmState, FormData>(confirmEmailLink, null);

  if (state?.message) return <Notice tone="info">{state.message}</Notice>;
  if (state?.error)
    return (
      <>
        <Notice tone="error">{state.error}</Notice>
        <p className="text-center text-sm">
          <Link
            href={type === "recovery" ? "/forgot-password" : "/login"}
            className="font-semibold text-primary"
          >
            {type === "recovery" ? "Get a new link" : "Go to log in"}
          </Link>
        </p>
      </>
    );
  return (
    <form action={formAction}>
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="next" value={next} />
      <SubmitButton label={button} />
    </form>
  );
}
