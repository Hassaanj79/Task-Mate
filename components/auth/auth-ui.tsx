"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { ArrowRight, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";

export function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
      {pending ? (
        <Loader2 className="size-[18px] animate-spin" />
      ) : (
        <>
          {label}
          <ArrowRight className="size-[18px]" />
        </>
      )}
    </Button>
  );
}

export function AuthField({
  label,
  name,
  type = "text",
  icon,
  placeholder,
  required,
  autoComplete,
  minLength,
  right,
}: {
  label: string;
  name: string;
  type?: string;
  icon: React.ReactNode;
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
  minLength?: number;
  right?: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-semibold text-secondary-foreground">
        {label}
      </span>
      <span className="flex h-[42px] items-center gap-2 rounded-[var(--radius)] border border-border-strong bg-card px-3 shadow-sm focus-within:border-primary focus-within:shadow-[0_0_0_3px_var(--accent)]">
        <span className="text-muted-foreground">{icon}</span>
        <input
          name={name}
          type={type}
          required={required}
          placeholder={placeholder}
          autoComplete={autoComplete}
          minLength={minLength}
          className="min-w-0 flex-1 border-0 bg-transparent text-sm font-medium outline-none"
        />
        {right}
      </span>
    </label>
  );
}

export function PasswordField({ label, isNew }: { label: string; isNew: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <AuthField
      label={label}
      name="password"
      type={show ? "text" : "password"}
      required
      minLength={isNew ? 6 : undefined}
      icon={<Lock className="size-[17px]" />}
      placeholder="••••••••"
      autoComplete={isNew ? "new-password" : "current-password"}
      right={
        <button
          type="button"
          aria-label={show ? "Hide password" : "Show password"}
          onClick={() => setShow((s) => !s)}
          className="text-muted-foreground"
        >
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      }
    />
  );
}

export function Notice({ tone, children }: { tone: "info" | "error"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          : "rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-700 dark:bg-blue-950 dark:text-blue-300"
      }
    >
      {children}
    </p>
  );
}

/** Centred single-purpose page: forgot password, new password, confirm. */
export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="w-full max-w-[360px]">
        <Logo markClassName="size-10" textClassName="text-[26px]" />
        <h1 className="mt-8 text-[25px] font-bold tracking-tight">{title}</h1>
        <p className="mb-6 mt-1.5 text-sm text-muted-foreground">{description}</p>
        <div className="space-y-4">{children}</div>
      </div>
    </main>
  );
}
