"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Combobox } from "@/components/settings/combobox";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { saveEmailSettings, type EmailSettings } from "@/lib/actions/profile";
import type { Profile } from "@/lib/database.types";
import type { EmailKind } from "@/lib/email/hours";
import { timezones } from "@/lib/timezones";
import { cn } from "@/lib/utils";

const KINDS: { kind: EmailKind; title: string; text: string }[] = [
  {
    kind: "messages",
    title: "Direct messages",
    text: "When you haven't read one in chat after ten minutes. At most one email an hour, with all of them.",
  },
  { kind: "assigned", title: "Assigned to you", text: "Tasks, deals, companies, contacts and follow-ups." },
  { kind: "mentions", title: "Mentions", text: "When someone tags you with @ in a comment or a CRM note, or in chat and you haven't read it after ten minutes." },
  {
    kind: "comments",
    title: "Comments and notes",
    text: "On tasks you created, follow or are assigned to, and on CRM records you own.",
  },
  { kind: "updates", title: "Changes", text: "To those tasks and records, like a new status or stage." },
];
const WHEN = [
  { value: "any", title: "Any time", text: "As it happens." },
  { value: "work", title: "Only in my working hours", text: "The rest waits until you start." },
  { value: "off", title: "Only outside my working hours", text: "The rest waits until you finish." },
] as const;
// Monday first; 0 is Sunday.
const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]] as const;

const pad = (n: number) => String(n).padStart(2, "0");
const TIMES = Array.from({ length: 48 }, (_, i) => `${pad(i >> 1)}:${i % 2 ? "30" : "00"}`);
const timeLabel = (t: string) => {
  const hour = Number(t.slice(0, 2));
  return `${hour % 12 || 12}:${t.slice(3, 5)} ${hour < 12 ? "AM" : "PM"}`;
};

export function EmailSettingsForm({ profile }: { profile: Profile }) {
  // Not locked while saving: actions run one after the other, each with every choice.
  const [, start] = useTransition();
  // Missing until migration 0031 is applied: then there's only on and off.
  const full = profile.email_off !== undefined;
  // Until migration 0045 there are no emails about chat.
  const chat = profile.push_off !== undefined;
  const [s, set] = useState({
    email_notifications: profile.email_notifications ?? true,
    email_off: (profile.email_off ?? []) as EmailKind[],
    email_when: profile.email_when ?? "any",
    work_days: profile.work_days ?? [1, 2, 3, 4, 5],
    work_start: (profile.work_start ?? "09:00").slice(0, 5),
    work_end: (profile.work_end ?? "17:00").slice(0, 5),
    timezone: profile.timezone ?? "",
  });

  function change(patch: Partial<typeof s>) {
    const before = s;
    const next = { ...s, ...patch };
    // Hours mean nothing without a timezone: start with this device's.
    if (next.email_when !== "any" && !next.timezone)
      next.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    set(next);
    const { email_notifications, timezone, ...choices } = next;
    const input: EmailSettings = full
      ? { email_notifications, ...choices, ...(timezone && { timezone }) }
      : { email_notifications };
    start(async () => {
      const { error } = await saveEmailSettings(input);
      if (!error) return;
      set(before);
      toast.error(error);
    });
  }

  const on = s.email_notifications;
  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-6">
        <div>
          <h2 className="text-[21px] font-semibold tracking-[-0.025em]">Email notifications</h2>
          <p className="text-sm text-muted-foreground">
            Sent to {profile.email}. Your own changes are never emailed to you. Changes here save right away.
          </p>
        </div>
        <Switch
          aria-label="Email notifications"
          className="mt-1.5"
          checked={on}
          onCheckedChange={(email_notifications) => change({ email_notifications })}
        />
      </div>

      {full && on && (
        <>
          <section className="space-y-1">
            <h3 className="text-[15px] font-semibold">What to email me</h3>
            <div className="divide-y">
              {KINDS.filter((k) => k.kind !== "messages" || chat).map(({ kind, title, text }) => (
                <div key={kind} className="flex items-center justify-between gap-6 py-3">
                  <div>
                    <Label htmlFor={`email-${kind}`}>{title}</Label>
                    <p className="text-[13px] text-muted-foreground">{text}</p>
                  </div>
                  <Switch
                    id={`email-${kind}`}
                    checked={!s.email_off.includes(kind)}
                              onCheckedChange={(want) =>
                      change({ email_off: want ? s.email_off.filter((k) => k !== kind) : [...s.email_off, kind] })
                    }
                  />
                </div>
              ))}
            </div>
          </section>

          <fieldset className="space-y-3">
            <legend className="text-[15px] font-semibold">When to email me</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {WHEN.map((w) => (
                <label
                  key={w.value}
                  className={cn(
                    "cursor-pointer rounded-xl border p-3 transition has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                    s.email_when === w.value ? "border-primary bg-accent" : "hover:border-border-strong",
                  )}
                >
                  <input
                    type="radio"
                    name="when"
                    className="sr-only"
                    checked={s.email_when === w.value}
                    onChange={() => change({ email_when: w.value })}
                  />
                  <span className="block text-[13.5px] font-medium">{w.title}</span>
                  <span className="text-[13px] text-muted-foreground">{w.text}</span>
                </label>
              ))}
            </div>

            {s.email_when !== "any" && (
              <div className="space-y-4 rounded-xl border bg-card p-4">
                <div role="group" aria-label="Working days" className="flex flex-wrap gap-1.5">
                  {DAYS.map(([day, label]) => {
                    const chosen = s.work_days.includes(day);
                    return (
                      <Button
                        key={day}
                        type="button"
                        size="sm"
                        variant={chosen ? "default" : "outline"}
                        aria-pressed={chosen}
                        // One day has to stay.
                        disabled={chosen && s.work_days.length === 1}
                        onClick={() =>
                          change({ work_days: chosen ? s.work_days.filter((d) => d !== day) : [...s.work_days, day] })
                        }
                      >
                        {label}
                      </Button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Time label="From" value={s.work_start} not={s.work_end} onChange={(work_start) => change({ work_start })} />
                  <span className="text-muted-foreground">to</span>
                  <Time label="To" value={s.work_end} not={s.work_start} onChange={(work_end) => change({ work_end })} />
                  {s.work_end < s.work_start && <span className="text-muted-foreground">the next day</span>}
                </div>
                <div className="max-w-xs space-y-1.5">
                  <Label className="text-[12.5px]">Timezone</Label>
                  <Combobox
                    options={timezones()}
                    value={s.timezone || null}
                    onChange={(timezone) => change({ timezone })}
                    placeholder="Select timezone"
                  />
                </div>
              </div>
            )}
          </fieldset>
        </>
      )}
    </div>
  );
}

function Time({
  label,
  value,
  not,
  onChange,
}: {
  label: string;
  value: string;
  not: string;
  onChange: (time: string) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 rounded-lg border bg-background px-2 text-sm"
    >
      {TIMES.filter((t) => t !== not).map((t) => (
        <option key={t} value={t}>
          {timeLabel(t)}
        </option>
      ))}
    </select>
  );
}
