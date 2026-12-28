"use client";

import { PageTitle } from "@/components/app/page-header";
import { useState, useTransition } from "react";
import { BellRing, MonitorSmartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { saveEmailSettings } from "@/lib/actions/profile";
import type { Profile } from "@/lib/database.types";
import { showExample, turnOff, turnOn, useDevice } from "@/lib/push/device";
import type { PushKind } from "@/lib/push/news";

const HELP = {
  blocked: "Your browser blocks notifications from this app. Allow them in the browser's settings for this site, then come back.",
  unsupported: "This browser can't show notifications.",
  iphone: "On an iPhone or iPad, first add the app to your Home Screen: tap Share, then Add to Home Screen. Open it from there and turn notifications on.",
};

/** Notifications on the device someone is using now. */
export function DeviceNotifications() {
  const { state, closedToo, desktop } = useDevice();
  const [busy, setBusy] = useState(false);
  const on = state === "on";
  const help = state === "blocked" || state === "unsupported" || state === "iphone" ? HELP[state] : null;
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg tone-soft">
          {desktop ? <MonitorSmartphone className="size-[18px]" /> : <BellRing className="size-[18px]" />}
        </span>
        <label htmlFor="device-news" className="min-w-0 flex-1 space-y-0.5">
          <span className="block text-sm font-medium">Notifications on this device</span>
          <span className="block text-[13px] text-muted-foreground">
            {desktop
              ? "They show while the app runs, also with its window closed."
              : on && !closedToo
                ? "They show while the app is open in a tab."
                : "For messages, mentions, tasks and the CRM, also when the app is closed."}
          </span>
        </label>
        <Switch
          id="device-news"
          checked={on}
          disabled={busy || !!help}
          onCheckedChange={async (want) => {
            setBusy(true);
            try {
              if (want) await turnOn();
              else await turnOff();
            } catch {
              toast.error("That didn't work. Check your connection and try again.");
            }
            setBusy(false);
          }}
        />
      </div>
      {help && <p className="mt-3 border-t pt-3 text-[13px] text-muted-foreground">{help}</p>}
      {on && (
        <Button variant="outline" size="sm" className="mt-3 ml-12" onClick={() => void showExample()}>
          Show an example
        </Button>
      )}
    </div>
  );
}

const KINDS: { kind: PushKind; title: string; text: string }[] = [
  { kind: "messages", title: "Messages", text: "Direct messages, every message in your channels, replies in your threads, and customers in Support. The bell at the top of a channel changes it for that one." },
  { kind: "mentions", title: "Mentions", text: "When someone tags you in chat, a support note, a comment, a document or a CRM note." },
  { kind: "reactions", title: "Reactions", text: "When a teammate reacts to something you wrote in chat or Support." },
  { kind: "assigned", title: "Assigned to you", text: "Tasks, deals, companies, contacts and follow-ups." },
  { kind: "updates", title: "Everything else", text: "Workflows, comments on your documents, new form answers and what's shared with you." },
];

export function PushSettings({ profile }: { profile: Profile }) {
  const [, start] = useTransition();
  // Missing until migration 0045 is applied: then a device is all there is to choose.
  const ready = profile.push_off !== undefined;
  const [off, setOff] = useState((profile.push_off ?? []) as PushKind[]);
  function change(kind: PushKind, want: boolean) {
    const before = off;
    const push_off = want ? off.filter((k) => k !== kind) : [...off, kind];
    setOff(push_off);
    start(async () => {
      const { error } = await saveEmailSettings({ email_notifications: profile.email_notifications ?? true, push_off });
      if (!error) return;
      setOff(before);
      toast.error(error);
    });
  }
  return (
    <section className="space-y-4">
      <PageTitle text="Turn them on for each phone and computer you want to hear from the app on." />
      <DeviceNotifications />
      {ready && (
        <div>
          <h2 className="text-[15px] font-semibold">What to notify me about</h2>
          <p className="text-[13px] text-muted-foreground">On all your devices.</p>
          <div className="divide-y">
            {KINDS.map(({ kind, title, text }) => (
              <div key={kind} className="flex items-center justify-between gap-6 py-3">
                <div>
                  <Label htmlFor={`push-${kind}`}>{title}</Label>
                  <p className="text-[13px] text-muted-foreground">{text}</p>
                </div>
                <Switch id={`push-${kind}`} checked={!off.includes(kind)} onCheckedChange={(want) => change(kind, want)} />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
