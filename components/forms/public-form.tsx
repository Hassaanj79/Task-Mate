"use client";

import { useRef, useState } from "react";
import { CircleCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QuestionInput } from "@/components/forms/form-fields";
import { parseFieldInput } from "@/lib/fields";
import { deliverNews } from "@/lib/push/ping";
import { createClient } from "@/lib/supabase/client";
import type { AnswerValue, ShownForm } from "@/lib/forms/types";

type Answers = Record<string, AnswerValue>;

function without<T>(from: Record<string, T>, key: string) {
  const rest = { ...from };
  delete rest[key];
  return rest;
}

export function PublicForm({ token, form }: { token: string; form: Extract<ShownForm, { state: "open" }> }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [thanks, setThanks] = useState<string | null>(null);
  // The same for every try, so a retry can't send the answers twice.
  const sending = useRef<string | null>(null);
  const trap = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    const ready: Answers = {};
    const wrong: Record<string, string> = {};
    for (const q of form.questions) {
      const v = answers[q.id];
      const empty = v === undefined || (typeof v === "string" && !v.trim());
      if (empty) {
        if (q.required) wrong[q.id] = "This one needs an answer.";
        continue;
      }
      if (q.type === "url") {
        const url = parseFieldInput("url", String(v));
        if (typeof url === "string") ready[q.id] = url;
        else wrong[q.id] = "That doesn't look like a link.";
      } else if (q.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim()))
        wrong[q.id] = "That doesn't look like an email address.";
      else ready[q.id] = v;
    }
    setErrors(wrong);
    setFailed(null);
    const first = form.questions.find((q) => wrong[q.id]);
    if (first) {
      const el = document.getElementById(`q-${first.id}`);
      el?.scrollIntoView({ block: "center" });
      (el?.matches("input,textarea,select") ? el : el?.querySelector("button"))?.focus();
      return;
    }
    // People don't see this box; programs that fill in everything do.
    if (trap.current?.value) {
      setThanks("");
      return;
    }
    setPending(true);
    sending.current ??= crypto.randomUUID();
    const { data, error } = await createClient().rpc("submit_form", {
      p_token: token,
      p_id: sending.current,
      p_answers: ready,
    });
    setPending(false);
    if (error)
      // P0001 is written for people.
      setFailed(error.code === "P0001" ? error.message : "Your answers weren't sent. Check your connection and try again.");
    else {
      setThanks(data.thanks);
      deliverNews();
    }
  }

  if (thanks !== null)
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-10 text-center">
        <CircleCheck className="size-12 text-success" strokeWidth={1.5} />
        <h1 className="text-2xl font-semibold tracking-[-0.025em]">Thank you</h1>
        <p className="max-w-md whitespace-pre-line text-muted-foreground">
          {thanks || "Your answers were sent."}
        </p>
        <Button
          variant="outline"
          className="mt-3"
          onClick={() => {
            sending.current = null;
            setAnswers({});
            setThanks(null);
          }}
        >
          Send another
        </Button>
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="space-y-7">
      <header className="space-y-2">
        <h1 className="text-[1.65rem] font-semibold leading-tight tracking-[-0.03em]">{form.title}</h1>
        {form.description && (
          <p className="whitespace-pre-line leading-relaxed text-muted-foreground">{form.description}</p>
        )}
      </header>
      {form.questions.map((q) => (
        <div key={q.id} className="space-y-2">
          <label htmlFor={`q-${q.id}`} className="block text-sm font-semibold">
            {q.label}
            {q.required && (
              <span className="ml-0.5 text-primary" title="Needs an answer">
                *
              </span>
            )}
          </label>
          <QuestionInput
            question={q}
            value={answers[q.id]}
            invalid={!!errors[q.id]}
            onChange={(v) => {
              setAnswers((a) => (v === undefined ? without(a, q.id) : { ...a, [q.id]: v }));
              if (errors[q.id]) setErrors((was) => without(was, q.id));
            }}
          />
          <p id={`q-${q.id}-help`} className="text-[13px] text-muted-foreground empty:hidden">
            {errors[q.id] ? <span className="text-destructive">{errors[q.id]}</span> : q.help}
          </p>
        </div>
      ))}
      <div aria-hidden className="absolute -left-[9999px]">
        <input ref={trap} tabIndex={-1} autoComplete="off" name="website_url" />
      </div>
      {failed && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {failed}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending || form.questions.length === 0}>
        {pending && <Loader2 className="size-4 animate-spin" />}
        {form.button}
      </Button>
    </form>
  );
}
