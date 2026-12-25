import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard, Notice } from "@/components/auth/auth-ui";
import { pathFromEmailLink } from "@/lib/safe-path";
import { ConfirmForm } from "./confirm-form";

export const metadata: Metadata = {
  // The address holds a one-time token: keep it out of Referer headers.
  referrer: "no-referrer",
  robots: { index: false },
};

const COPY: Record<string, { title: string; description: string; button: string }> = {
  email: {
    title: "Confirm it's you",
    description: "Continue to finish signing in with this email address.",
    button: "Continue",
  },
  invite: {
    title: "Accept your invitation",
    description: "Next, you'll choose a password.",
    button: "Accept invitation",
  },
  recovery: {
    title: "Reset your password",
    description: "Next, you'll choose a new password.",
    button: "Continue",
  },
  email_change: {
    title: "Confirm your email address",
    description: "Confirm the change to your account's email address.",
    button: "Confirm change",
  },
};

// Links in our emails land here. The token is only used once the button is
// pressed, so link scanners that open every URL can't use it up.
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token_hash, type, next } = await searchParams;
  const copy = typeof type === "string" && Object.hasOwn(COPY, type) ? COPY[type] : null;

  if (!copy || typeof token_hash !== "string" || !token_hash) {
    return (
      <AuthCard title="This link is incomplete" description="Part of the address is missing.">
        <Notice tone="error">Open the link from the email again, or copy all of it.</Notice>
        <p className="text-center text-sm">
          <Link href="/login" className="font-semibold text-primary">
            Go to log in
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={copy.title} description={copy.description}>
      <ConfirmForm
        tokenHash={token_hash}
        type={type as string}
        next={pathFromEmailLink(next)}
        button={copy.button}
      />
    </AuthCard>
  );
}
