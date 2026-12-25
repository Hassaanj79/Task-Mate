"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Mail, User } from "lucide-react";
import {
  signInWithPassword,
  signUpWithPassword,
  type AuthState,
} from "@/lib/actions/auth";
import {
  AuthField,
  Notice,
  PasswordField,
  SubmitButton,
} from "@/components/auth/auth-ui";
import { Logo } from "@/components/brand/logo";
import { APP_NAME } from "@/lib/brand";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const params = useSearchParams();
  const redirect = params.get("redirect") ?? "/";
  const checkEmail = params.get("check_email");
  const urlError = params.get("error");
  const isSignup = mode === "signup";

  const action = isSignup ? signUpWithPassword : signInWithPassword;
  const [state, formAction] = useActionState<AuthState, FormData>(action, null);

  return (
    <div className="flex min-h-dvh">
      {/* Left: form */}
      <div className="flex grow items-center justify-center overflow-y-auto p-6">
        <div className="w-full max-w-[360px]">
          <Logo markClassName="size-10" textClassName="text-[26px]" />
          <h1 className="mt-8 text-[28px] font-medium tracking-[-0.035em]">
            {isSignup ? "Create your account" : "Welcome back"}
          </h1>
          <p className="mb-6 mt-1.5 text-sm text-muted-foreground">
            {isSignup
              ? "Use the email address your invitation was sent to."
              : "Log in to pick up where you left off."}
          </p>

          {checkEmail && (
            <div className="mb-4">
              <Notice tone="info">
                Check your email to confirm your account, then sign in.
              </Notice>
            </div>
          )}
          {(state?.error || urlError) && (
            <div className="mb-4">
              <Notice tone="error">{state?.error ?? urlError}</Notice>
            </div>
          )}

          <form action={formAction} className="space-y-3.5">
            <input type="hidden" name="redirect" value={redirect} />
            {isSignup && (
              <AuthField
                label="Full name"
                name="full_name"
                icon={<User className="size-[17px]" />}
                placeholder="Maya Chen"
                autoComplete="name"
              />
            )}
            <AuthField
              label="Email"
              name="email"
              type="email"
              required
              icon={<Mail className="size-[17px]" />}
              placeholder="you@company.com"
              autoComplete="email"
            />
            <PasswordField label="Password" isNew={isSignup} />
            {!isSignup && (
              <p className="text-right text-[13px]">
                <Link href="/forgot-password" className="font-semibold text-primary">
                  Forgot password?
                </Link>
              </p>
            )}
            <SubmitButton label={isSignup ? "Create account" : "Log in"} />
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {isSignup ? "Already have an account? " : "Been invited? "}
            <Link
              href={`${isSignup ? "/login" : "/signup"}${redirect === "/" ? "" : `?redirect=${encodeURIComponent(redirect)}`}`}
              className="font-semibold text-primary"
            >
              {isSignup ? "Log in" : "Create your account"}
            </Link>
          </p>
        </div>
      </div>

      {/* Right: decorative panel */}
      <div
        className="dark relative m-3 hidden w-[46%] max-w-[680px] flex-col justify-center overflow-hidden rounded-3xl bg-background p-10 text-foreground lg:flex"
      >
        <div className="mx-auto flex max-w-[440px] flex-col gap-5">
          <p className="text-[40px] font-medium leading-[1.06] tracking-[-0.042em]">
            One calm place to see <span className="text-primary">what&apos;s next.</span>
          </p>
          <p className="text-sm text-muted-foreground">
            {APP_NAME} is where the GetRepair team plans, assigns and tracks its work.
          </p>
          <MiniBoard />
        </div>
      </div>
    </div>
  );
}

function MiniBoard() {
  const cols = [
    { name: "To Do", color: "var(--muted-foreground)", cards: ["Review intake form", "Plan next release"] },
    { name: "In Progress", color: "var(--primary)", cards: ["Ticket search"] },
    { name: "Done", color: "var(--success)", cards: ["Update pricing page"] },
  ];
  return (
    <div className="mt-3 flex items-start gap-2.5 rounded-[var(--radius-md)] border bg-card p-3.5 shadow-md">
      {cols.map((c) => (
        <div key={c.name} className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-secondary-foreground">
            <span className="size-[7px] rounded-full" style={{ backgroundColor: c.color }} />
            {c.name}
          </div>
          {c.cards.map((t) => (
            <div key={t} className="rounded-[9px] border bg-muted/50 p-2.5">
              <p className="text-[11.5px] font-medium leading-tight">{t}</p>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
