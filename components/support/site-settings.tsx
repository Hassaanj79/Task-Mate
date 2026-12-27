"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, MessageCircle, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageTitle } from "@/components/app/page-header";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { ConfirmDelete } from "@/components/crm/confirm";
import { NotReady } from "@/components/crm/not-ready";
import { selectClass } from "@/components/crm/parts";
import { Install, Signing } from "@/components/support/install";
import { Box, useSites, useTeam } from "@/components/support/parts";
import { Prompts } from "@/components/support/prompts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { supportKeys } from "@/lib/support/api";
import { inkOn } from "@/lib/support/color";
import { cleanDomain } from "@/lib/support/domains";
import { REPLY_TIME } from "@/lib/support/hours";
import type { ReplyTime, Site } from "@/lib/support/types";
import { cn } from "@/lib/utils";

export function SiteSettings({ id }: { id: string }) {
  const { activeSlug } = useShell();
  const { setUp } = useSupport();
  const sites = useSites();
  const site = sites.data?.find((s) => s.id === id);
  if (!setUp) return <NotReady what="Support" migration="0046" />;
  if (sites.isPending) return <Skeleton className="h-96 rounded-xl" />;
  if (!site) return <EmptyState text={sites.isError ? "The website couldn't be loaded. Reload the page to try again." : "This website isn't there anymore."} />;
  return (
    <div className="space-y-6">
      <PageTitle
        title={site.name} back={{ href: `/${activeSlug}/settings/support`, label: "Websites" }}
        action={<Button variant="outline" size="sm" asChild><a href={`/m/${site.key}`} target="_blank" rel="noopener noreferrer"><ExternalLink /> Try the chat</a></Button>}
      />
      <Install site={site} />
      <Form site={site} />
      <Prompts site={site} />
      <Signing site={site} />
      <Remove site={site} />
    </div>
  );
}

function Field({ id, label, note, children }: { id: string; label: string; note?: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}{note && <p className="text-xs text-pretty text-muted-foreground">{note}</p>}</div>;
}
function Toggle({ label, note, checked, onChange }: { label: string; note?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div><p className="text-sm font-medium">{label}</p>{note && <p className="text-xs text-pretty text-muted-foreground">{note}</p>}</div>
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const COLORS = ["#c94229", "#d97706", "#15803d", "#0f766e", "#2563eb", "#4f46e5", "#9333ea", "#db2777", "#1f2937"];

type Fields = Omit<Site, "id" | "org_id" | "key" | "created_by" | "created_at" | "signed_only">;
const fieldsOf = ({ name, enabled, domains, color, side, greeting, intro, reply_time, hours, away, ask_email, ask_rating, show_team, team, assign, reassign, make_leads }: Site): Fields =>
  ({ name, enabled, domains, color, side, greeting, intro, reply_time, hours, away, ask_email, ask_rating, show_team, team, assign, reassign, make_leads });

function Form({ site }: { site: Site }) {
  const { orgId } = useSupport();
  const { nameOf } = useChat();
  const team = useTeam();
  const qc = useQueryClient();
  const [saved, setSaved] = useState(() => fieldsOf(site));
  const [f, setF] = useState(saved);
  const [domains, setDomains] = useState(site.domains.join("\n"));
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<Fields>) => setF((x) => ({ ...x, ...changes }));
  const changed = JSON.stringify(f) !== JSON.stringify(saved) || domains !== saved.domains.join("\n");

  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const typed = domains.split(/[\s,]+/).filter(Boolean);
    const clean = typed.map(cleanDomain);
    const wrong = typed.find((_, i) => !clean[i]);
    if (wrong) return void toast.error(`${wrong} doesn't look like a website address.`);
    if (f.hours && Object.values(f.hours.days).some(([a, b]) => !a || !b || a === b)) return void toast.error("Give each day an opening and a closing time.");
    const next = { ...f, name: f.name.trim(), domains: [...new Set(clean as string[])] };
    setBusy(true);
    const { error } = await createClient().from("support_sites").update(next).eq("id", site.id);
    setBusy(false);
    if (error) return void toast.error("The settings couldn't be saved. Try again.");
    setSaved(next);
    setF(next);
    setDomains(next.domains.join("\n"));
    toast.success("Saved. The website shows it within a few minutes.");
    void qc.invalidateQueries({ queryKey: supportKeys.sites(orgId) });
  }
  const day = (d: number, value: [string, string] | null) => {
    if (!f.hours) return;
    const days = { ...f.hours.days };
    if (value) days[String(d)] = value;
    else delete days[String(d)];
    set({ hours: { ...f.hours, days } });
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      <Box title="Look and texts">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="space-y-4">
            <Toggle label="The chat is on" note="Turned off, the button disappears from the website." checked={f.enabled} onChange={(enabled) => set({ enabled })} />
            <Field id="s-name" label="Name"><Input id="s-name" required maxLength={80} value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">Color</legend>
              <div className="flex flex-wrap items-center gap-2">
                {COLORS.map((c) => (
                  <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={f.color === c} onClick={() => set({ color: c })} className={cn("size-7 rounded-full ring-offset-2 ring-offset-card", f.color === c && "ring-2 ring-foreground")} style={{ background: c }} />
                ))}
                <input type="color" aria-label="Another color" value={f.color} onChange={(e) => set({ color: e.target.value.toLowerCase() })} className="h-7 w-10 cursor-pointer rounded border bg-transparent" />
              </div>
            </fieldset>
            <Field id="s-side" label="Where the button is">
              <select id="s-side" className={selectClass} value={f.side} onChange={(e) => set({ side: e.target.value as Site["side"] })}><option value="right">Bottom right</option><option value="left">Bottom left</option></select>
            </Field>
            <Field id="s-greeting" label="Greeting"><Input id="s-greeting" maxLength={80} value={f.greeting} onChange={(e) => set({ greeting: e.target.value })} /></Field>
            <Field id="s-intro" label="Below the greeting"><Textarea id="s-intro" rows={2} maxLength={200} value={f.intro} onChange={(e) => set({ intro: e.target.value })} /></Field>
            <Toggle label="Show who is online" note="First names and pictures of up to four teammates who are online." checked={f.show_team} onChange={(show_team) => set({ show_team })} />
          </div>
          <Preview site={f} />
        </div>
      </Box>

      <Box title="When you answer">
        <Field id="s-time" label="What people can expect">
          <select id="s-time" className={selectClass} value={f.reply_time} onChange={(e) => set({ reply_time: e.target.value as ReplyTime })}>
            <option value="">Say nothing about it</option>
            {(["minutes", "hours", "day"] as const).map((t) => <option key={t} value={t}>{REPLY_TIME[t]}</option>)}
          </select>
        </Field>
        <Toggle
          label="Opening hours" note="Outside them the chat says when you're back. People can still write."
          checked={!!f.hours}
          onChange={(on) => set({ hours: on ? { tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", days: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, ["09:00", "17:00"]])) } : null })}
        />
        {f.hours && (
          <>
            <Field id="s-zone" label="Time zone">
              <select id="s-zone" className={selectClass} value={f.hours.tz} onChange={(e) => set({ hours: { ...f.hours!, tz: e.target.value } })}>
                {[...new Set([f.hours.tz, "UTC", ...Intl.supportedValuesOf("timeZone")])].map((z) => <option key={z}>{z}</option>)}
              </select>
            </Field>
            <ul className="divide-y rounded-lg border">
              {WEEK.map((d) => {
                const h = f.hours!.days[String(d)];
                return (
                  <li key={d} className="flex min-h-12 flex-wrap items-center gap-3 px-3 py-2">
                    <Label className="w-32 font-normal"><Checkbox checked={!!h} onCheckedChange={(on) => day(d, on === true ? ["09:00", "17:00"] : null)} /> {DAYS[d]}</Label>
                    {h ? (
                      <span className="flex items-center gap-2 text-sm">
                        <Input type="time" required aria-label={`${DAYS[d]} from`} value={h[0]} onChange={(e) => day(d, [e.target.value, h[1]])} className="w-28" />to
                        <Input type="time" required aria-label={`${DAYS[d]} to`} value={h[1]} onChange={(e) => day(d, [h[0], e.target.value])} className="w-28" />
                      </span>
                    ) : <span className="text-[13px] text-muted-foreground">Closed</span>}
                  </li>
                );
              })}
            </ul>
            <Field id="s-away" label="Message while you're closed"><Textarea id="s-away" rows={2} maxLength={300} value={f.away} onChange={(e) => set({ away: e.target.value })} /></Field>
          </>
        )}
      </Box>

      <Box title="Visitors">
        <Field id="s-email" label="Ask for an email address" note="With an address, they get your answer by email when they've left the website.">
          <select id="s-email" className={selectClass} value={f.ask_email} onChange={(e) => set({ ask_email: e.target.value as Site["ask_email"] })}>
            <option value="after">After their first message</option><option value="before">Before they can write</option><option value="never">Never</option>
          </select>
        </Field>
        <Toggle label="Ask how it went" note="When a conversation is closed, they can rate it." checked={f.ask_rating} onChange={(ask_rating) => set({ ask_rating })} />
        <Toggle label="Add them to the CRM as leads" note="Whoever leaves an email address that isn't in the CRM yet becomes a new contact." checked={f.make_leads} onChange={(make_leads) => set({ make_leads })} />
        <Field id="s-domains" label="Websites it may show on" note="One on each line, such as example.com. Addresses below it, such as shop.example.com, are included. Empty: any website.">
          <Textarea id="s-domains" rows={3} spellCheck={false} placeholder="example.com" value={domains} onChange={(e) => setDomains(e.target.value)} />
        </Field>
      </Box>

      <Box title="Team">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Who hears about new conversations</legend>
          <p className="text-xs text-muted-foreground">With nobody chosen, everyone who can answer does. The whole team can always open them all.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {team.map((p) => (
              <Label key={p.id} className="flex items-center gap-2 text-[13px] font-normal">
                <Checkbox checked={f.team.includes(p.id)} onCheckedChange={(on) => set({ team: on === true ? [...f.team, p.id] : f.team.filter((x) => x !== p.id) })} />{nameOf(p.id)}
              </Label>
            ))}
          </div>
        </fieldset>
        <Field id="s-assign" label="New conversations go to" note={f.assign === "turns" ? "Online: Task Mate is open somewhere and they haven't set themselves to offline. If nobody is, it waits in the team inbox until someone takes or answers it." : "Whoever takes or answers it first gets it."}>
          <select id="s-assign" className={selectClass} value={f.assign} onChange={(e) => set({ assign: e.target.value as Site["assign"] })}>
            <option value="nobody">The team inbox, for anyone to pick up</option><option value="turns">Whoever is online, in turn</option>
          </select>
        </Field>
        <Toggle
          label="Reassign replies when a teammate is offline"
          note={(f.reassign ? "When a customer writes again and whoever has the conversation is offline, it goes to the team inbox for anyone to pick up." : "When a customer writes again, it stays with whoever has the conversation, even while they're offline.") + " Teammates can choose differently for themselves, under their status in Support."}
          checked={!!f.reassign} onChange={(reassign) => set({ reassign })}
        />
      </Box>

      {changed && (
        <div className="sticky bottom-3 z-20 flex items-center justify-end gap-2 rounded-xl border bg-popover p-2 pl-4 shadow-lg">
          <p className="mr-auto text-[13px] text-muted-foreground">You have changes that aren&apos;t saved.</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => { setF(saved); setDomains(saved.domains.join("\n")); }}>Undo</Button>
          <Button type="submit" size="sm" disabled={busy}>Save changes</Button>
        </div>
      )}
    </form>
  );
}

function Preview({ site: s }: { site: Fields }) {
  const ink = inkOn(s.color);
  return (
    <figure className="self-start">
      <div aria-hidden className="overflow-hidden rounded-2xl border bg-white text-[#141414] shadow-md">
        <div className="px-4 pt-5 pb-9" style={{ background: s.color, color: ink }}>
          <p className="text-xs font-medium">{s.name}</p>
          <p className="mt-4 text-xl font-semibold tracking-tight break-words">{s.greeting}</p>
          <p className="mt-1 text-[13px] break-words">{s.intro}</p>
        </div>
        <div className="mx-3 -mt-5 mb-4 rounded-xl border bg-white p-3 shadow-sm">
          <p className="text-[13px] font-semibold">Send us a message</p>
          {s.reply_time && <p className="text-xs text-[#5c5c5c]">{REPLY_TIME[s.reply_time]}</p>}
        </div>
      </div>
      <div aria-hidden className={cn("mt-3 flex", s.side === "right" && "justify-end")}>
        <span className="flex size-12 items-center justify-center rounded-full shadow-md" style={{ background: s.color, color: ink }}><MessageCircle className="size-5" /></span>
      </div>
      <figcaption className="mt-2 text-center text-xs text-muted-foreground">Roughly what visitors see</figcaption>
    </figure>
  );
}

function Remove({ site }: { site: Site }) {
  const { activeSlug } = useShell();
  const { orgId, refresh } = useSupport();
  const qc = useQueryClient();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  async function remove() {
    setAsking(false);
    const { error } = await createClient().from("support_sites").delete().eq("id", site.id);
    if (error) return void toast.error("The website couldn't be deleted.");
    router.push(`/${activeSlug}/settings/support`);
    void qc.invalidateQueries({ queryKey: supportKeys.sites(orgId) });
    refresh();
  }
  return (
    <Box title="Delete this website" text="To only take the chat off the website, turn it off above.">
      <Button variant="outline" size="sm" onClick={() => setAsking(true)}><Trash2 /> Delete…</Button>
      {asking && <ConfirmDelete title={`Delete ${site.name}?`} text="All its conversations, visitors and messages that open by themselves go too, and so do articles made only for it. This can't be undone." onClose={() => setAsking(false)} onConfirm={() => void remove()} />}
    </Box>
  );
}
