"use client";

import { useState } from "react";
import { Check, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateField } from "@/components/task/date-field";
import { chosenOptions, fieldText, parseFieldInput } from "@/lib/fields";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { CustomField, FieldOption, FieldValue } from "@/lib/database.types";

export function OptionChip({ option }: { option: FieldOption }) {
  return (
    <span
      className="inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[11px] font-medium"
      style={{
        backgroundColor: `color-mix(in oklch, ${option.color} 16%, transparent)`,
        color: `color-mix(in oklch, ${option.color} 80%, var(--foreground))`,
      }}
    >
      {option.name}
    </span>
  );
}

/** Read-only look of a value; null when empty. */
export function FieldFace({ field, value }: { field: CustomField; value?: FieldValue }) {
  const options = chosenOptions(field, value);
  if (options.length > 0)
    return (
      <span className="flex min-w-0 flex-wrap items-center gap-1">
        {options.map((o) => (
          <OptionChip key={o.id} option={o} />
        ))}
      </span>
    );
  const text = fieldText(field, value);
  if (!text) return null;
  return (
    <span className="block truncate text-sm" title={text}>
      {field.type === "url" ? text.replace(/^https?:\/\/(www\.)?/, "") : text}
    </span>
  );
}

/** Editor for one field. Key it by task when the task can change. */
export function FieldInput({
  field,
  value,
  disabled = false,
  autoFocus = false,
  onCommit,
  onInvalid,
}: {
  field: CustomField;
  value?: FieldValue;
  disabled?: boolean;
  autoFocus?: boolean;
  /** null clears the value. */
  onCommit: (value: FieldValue | null) => void;
  /** What was typed isn't a number or a link, and was put back. */
  onInvalid?: () => void;
}) {
  if (field.type === "checkbox")
    return (
      <Checkbox
        aria-label={field.name}
        checked={value === true}
        disabled={disabled}
        onCheckedChange={(v) => onCommit(v === true ? true : null)}
      />
    );
  if (disabled)
    return field.type === "url" && value ? (
      <OpenLink href={String(value)} showText />
    ) : (
      <FieldFace field={field} value={value} />
    );
  if (field.type === "date")
    return (
      <DateField
        aria-label={field.name}
        autoFocus={autoFocus}
        value={typeof value === "string" ? value : null}
        onCommit={onCommit}
        className="h-8 w-full"
      />
    );
  if (field.type === "select" || field.type === "multi_select")
    return <OptionsMenu field={field} value={value} onCommit={onCommit} />;

  return (
    <div className="flex items-center gap-1">
      <TextValue field={field} value={value} autoFocus={autoFocus} onCommit={onCommit} onInvalid={onInvalid} />
      {field.type === "url" && value !== undefined && <OpenLink href={String(value)} />}
    </div>
  );
}

function OpenLink({ href, showText = false }: { href: string; showText?: boolean }) {
  // The database only accepts http(s) links; this keeps it true regardless.
  if (!/^https?:\/\//i.test(href)) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={showText ? undefined : "Open link"}
      className="flex min-w-0 items-center gap-1 rounded p-1 text-sm text-primary hover:underline"
    >
      {showText && <span className="truncate">{href.replace(/^https?:\/\/(www\.)?/, "")}</span>}
      <ExternalLink className="size-3.5 shrink-0" />
    </a>
  );
}

function TextValue({
  field,
  value,
  autoFocus,
  onCommit,
  onInvalid,
}: {
  field: CustomField;
  value?: FieldValue;
  autoFocus: boolean;
  onCommit: (value: FieldValue | null) => void;
  onInvalid?: () => void;
}) {
  const saved = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(saved);
  const [seen, setSeen] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    setDraft(saved);
  }
  function commit() {
    if (draft.trim() === saved) return;
    const next = parseFieldInput(field.type, draft);
    if (next === undefined) {
      toast.error(field.type === "number" ? "Enter a number." : "Enter a web address.");
      setDraft(saved);
      onInvalid?.();
      return;
    }
    onCommit(next);
  }
  return (
    <Input
      aria-label={field.name}
      autoFocus={autoFocus}
      value={draft}
      inputMode={field.type === "number" ? "decimal" : undefined}
      maxLength={2000}
      placeholder={field.type === "url" ? "https://…" : "Empty"}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="h-8 w-full"
    />
  );
}

function OptionsMenu({
  field,
  value,
  onCommit,
}: {
  field: CustomField;
  value?: FieldValue;
  onCommit: (value: FieldValue | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = chosenOptions(field, value).map((o) => o.id);
  const multi = field.type === "multi_select";

  function pick(id: string) {
    const on = chosen.includes(id);
    if (!multi) {
      setOpen(false);
      onCommit(on ? null : id);
      return;
    }
    const next = on ? chosen.filter((x) => x !== id) : [...chosen, id];
    onCommit(next.length > 0 ? next : null);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${field.name}: ${fieldText(field, value) || "empty"}`}
          className="flex min-h-8 w-full items-center rounded-md px-1.5 text-left hover:bg-accent"
        >
          {chosen.length > 0 ? (
            <FieldFace field={field} value={value} />
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-72 w-56 gap-0.5 overflow-y-auto p-1.5">
        {field.options.map((o) => (
          <button
            key={o.id}
            type="button"
            role={multi ? "checkbox" : "radio"}
            aria-checked={chosen.includes(o.id)}
            onClick={() => pick(o.id)}
            className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent"
          >
            <span className="min-w-0 flex-1">
              <OptionChip option={o} />
            </span>
            <Check className={cn("size-4", !chosen.includes(o.id) && "opacity-0")} />
          </button>
        ))}
        {chosen.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setOpen(false);
              onCommit(null);
            }}
          >
            Clear
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
