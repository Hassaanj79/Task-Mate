"use client";

import { Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { AnswerValue, ShownQuestion } from "@/lib/forms/types";
import { cn } from "@/lib/utils";

/** The control for one question. `value` undefined is no answer yet. */
export function QuestionInput({
  question: q,
  value,
  disabled = false,
  invalid = false,
  onChange,
}: {
  question: ShownQuestion;
  value: AnswerValue | undefined;
  disabled?: boolean;
  invalid?: boolean;
  onChange?: (value: AnswerValue | undefined) => void;
}) {
  const set = (v: AnswerValue | undefined) => onChange?.(v);
  const shared = {
    id: `q-${q.id}`,
    disabled,
    "aria-invalid": invalid || undefined,
    "aria-describedby": `q-${q.id}-help`,
  };
  const text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  const box = "h-10 bg-card text-base sm:text-sm";

  switch (q.type) {
    case "long_text":
      return (
        <Textarea
          {...shared}
          value={text}
          rows={4}
          maxLength={20000}
          onChange={(e) => set(e.target.value || undefined)}
          className="min-h-24 bg-card text-base sm:text-sm"
        />
      );
    case "checkbox":
      return (
        <label
          className={cn(
            "flex w-fit items-center gap-2.5 rounded-lg border bg-card px-3 py-2.5 text-sm",
            !disabled && "cursor-pointer hover:border-border-strong",
            invalid && "border-destructive",
          )}
        >
          <input
            {...shared}
            type="checkbox"
            checked={value === true}
            onChange={(e) => set(e.target.checked || undefined)}
            className="size-4 accent-primary-solid"
          />
          Yes
        </label>
      );
    case "select":
    case "multi_select": {
      const many = q.type === "multi_select";
      const picked = Array.isArray(value) ? value : value ? [String(value)] : [];
      // A long list is easier to pick from as a menu.
      if (!many && q.options.length > 8)
        return (
          <select
            {...shared}
            value={text}
            onChange={(e) => set(e.target.value || undefined)}
            className={cn(box, "w-full rounded-lg border border-input px-2.5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50")}
          >
            <option value="">Choose…</option>
            {q.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        );
      return (
        <div
          id={shared.id}
          role={many ? "group" : "radiogroup"}
          aria-label={q.label}
          className="flex flex-wrap gap-2"
        >
          {q.options.length === 0 && <p className="text-sm text-muted-foreground">No choices yet.</p>}
          {q.options.map((o) => {
            const on = picked.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                role={many ? "checkbox" : "radio"}
                aria-checked={on}
                disabled={disabled}
                onClick={() => {
                  const next = many
                    ? on
                      ? picked.filter((x) => x !== o.id)
                      : [...picked, o.id]
                    : on
                      ? []
                      : [o.id];
                  set(next.length === 0 ? undefined : many ? next : next[0]);
                }}
                className={cn(
                  "flex min-h-10 items-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-left text-sm transition enabled:hover:border-border-strong",
                  on && "border-primary bg-accent font-medium text-accent-foreground enabled:hover:border-primary",
                  invalid && !on && "border-destructive",
                )}
              >
                {on && <Check className="size-3.5" />}
                {o.name}
              </button>
            );
          })}
        </div>
      );
    }
    case "number":
      return (
        <Input
          {...shared}
          type="number"
          step="any"
          value={text}
          onChange={(e) => {
            const n = e.target.valueAsNumber;
            set(Number.isNaN(n) ? undefined : n);
          }}
          className={cn(box, "max-w-48")}
        />
      );
    case "date":
      return (
        <Input
          {...shared}
          type="date"
          value={text}
          onChange={(e) => set(e.target.value || undefined)}
          className={cn(box, "w-48")}
        />
      );
    default:
      return (
        <Input
          {...shared}
          type={q.type === "email" ? "email" : "text"}
          inputMode={q.type === "url" ? "url" : undefined}
          autoComplete={q.type === "email" ? "email" : undefined}
          placeholder={q.type === "url" ? "https://" : q.type === "email" ? "name@example.com" : undefined}
          value={text}
          maxLength={2000}
          onChange={(e) => set(e.target.value || undefined)}
          className={box}
        />
      );
  }
}
