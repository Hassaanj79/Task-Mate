"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, CircleCheck, Columns3, Download, Hourglass, MessagesSquare, Reply, Smile, Target, Timer, Zap } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { ToneIcon } from "@/components/app/tone-icon";
import { useChat } from "@/components/chat/chat-context";
import { Face } from "@/components/chat/parts";
import { NotReady } from "@/components/crm/not-ready";
import { count } from "@/components/reports/format";
import { Card, Num, Scroller, Tile } from "@/components/reports/parts";
import { took } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toCsv } from "@/lib/csv";
import { supportKeys } from "@/lib/support/api";
import type { Performance, Took } from "@/lib/support/types";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const EVERYONE = "everyone";
const TARGETS = [60, 120, 300, 600, 1800, 3600, 14_400, 86_400];
type Middle = "avg" | "mid";
type Prefs = { by: Middle; hours: boolean; target: number; hidden: string[] };
const DEFAULTS: Prefs = { by: "avg", hours: true, target: 300, hidden: ["took", "close"] };
const prefsKey = "support-report";

function readPrefs(): Prefs {
  try {
    const p = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(prefsKey) ?? "{}") } as Prefs;
    return { by: p.by === "mid" ? "mid" : "avg", hours: p.hours !== false, target: TARGETS.includes(p.target) ? p.target : 300, hidden: Array.isArray(p.hidden) ? p.hidden : [] };
  } catch {
    return DEFAULTS;
  }
}

type Column = { id: string; name: string; value: (p: Performance, by: Middle) => number | null; show: (n: number) => string; /** For a spreadsheet. */ unit?: string };
const length = (id: string, name: string, of: (p: Performance) => Took): Column => ({ id, name, value: (p, by) => of(p)[by], show: took, unit: "minutes" });
const COLUMNS: Column[] = [
  { id: "conversations", name: "Conversations", value: (p) => p.conversations, show: count },
  { id: "sent", name: "Answers", value: (p) => p.sent, show: count },
  { id: "took", name: "Picked up", value: (p) => p.took, show: count },
  length("first", "First response", (p) => p.first),
  length("reply", "Time to reply", (p) => p.reply),
  { id: "in_time", name: "In time", value: (p) => (p.reply.n ? (p.in_time / p.reply.n) * 100 : null), show: (n) => `${Math.round(n)}%`, unit: "%" },
  length("handling", "Handling time", (p) => p.handling),
  { id: "closed", name: "Closed", value: (p) => p.close.n, show: count },
  length("close", "Time to close", (p) => p.close),
  { id: "rating", name: "Rating", value: (p) => p.rating, show: (n) => n.toFixed(1) },
];

/** How fast and how well the team answers, together and one by one. */
export function TeamPerformance({ from, to, site, person, onPerson }: { from: string; to: string; site: string | null; person: string | null; onPerson: (id: string | null) => void }) {
  const { orgId } = useSupport();
  const { nameOf } = useChat();
  const [prefs, setPrefs] = useState(readPrefs);
  const [sort, setSort] = useState<{ id: string; up: boolean }>({ id: "sent", up: false });
  const set = (next: Partial<Prefs>) => {
    const all = { ...prefs, ...next };
    setPrefs(all);
    localStorage.setItem(prefsKey, JSON.stringify(all));
  };
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: [...supportKeys.all(orgId), "performance", from, to, site, prefs.hours, prefs.target],
    queryFn: async () => {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const { data, error } = await createClient().rpc("support_performance", { p_org: orgId, p_from: from, p_to: to, p_zone: zone, p_site: site, p_hours: prefs.hours, p_target: prefs.target });
      if (error?.code === "PGRST202") return null;
      if (error) throw error;
      return data as Performance[];
    },
    placeholderData: (before) => before,
  });
  if (data === null) return <NotReady what="How the team does" migration="0049" />;
  if (isError && !data) return <EmptyState text="The numbers of the team couldn't be loaded."><Button variant="outline" onClick={() => void refetch()}>Try again</Button></EmptyState>;
  if (!data) return <Skeleton className="h-72 rounded-xl" />;

  const people = data.filter((p) => p.id !== null) as (Performance & { id: string })[];
  const picked = person ? people.find((p) => p.id === person) : undefined;
  const all = data.find((p) => p.id === null)!;
  const x = person ? picked : all;
  const { by } = prefs;
  const columns = COLUMNS.filter((c) => !prefs.hidden.includes(c.id));
  const sorted = COLUMNS.find((c) => c.id === sort.id)!;
  const rows = (person ? people.filter((p) => p.id === person) : [...people]).sort((a, b) => {
    const [m, n] = [sorted.value(a, by), sorted.value(b, by)];
    // Those without a number come last either way.
    if (m === null || n === null) return +(m === null) - +(n === null);
    return sort.up ? m - n : n - m;
  });
  const kind = by === "avg" ? "average" : "half were faster";
  const of = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

  function download() {
    const shown = columns.map((c) => (c.unit ? `${c.name} (${c.unit})` : c.name));
    const line = (p: Performance) => columns.map((c) => {
      const v = c.value(p, by);
      return v === null ? "" : Math.round((c.unit === "minutes" ? v / 60 : v) * 100) / 100;
    });
    const csv = toCsv([["Person", ...shown], ...rows.map((p) => [nameOf(p.id), ...line(p)]), ...(person ? [] : [["Everyone", ...line(all)]])]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `support-team-${from}-to-${to}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2" role="group" aria-label="What to show">
        <Select value={person ?? EVERYONE} onValueChange={(v) => onPerson(v === EVERYONE ? null : v)}>
          <SelectTrigger size="sm" aria-label="Person" className="max-w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={EVERYONE}>Everyone</SelectItem>
            {[...new Set([...people.map((p) => p.id), ...(person ? [person] : [])])].map((id) => <SelectItem key={id} value={id}>{nameOf(id)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={by} onValueChange={(v) => set({ by: v as Middle })}>
          <SelectTrigger size="sm" aria-label="Average or median"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="avg">Average</SelectItem><SelectItem value="mid">Median</SelectItem></SelectContent>
        </Select>
        <Select value={String(prefs.target)} onValueChange={(v) => set({ target: Number(v) })}>
          <SelectTrigger size="sm" aria-label="Target for an answer"><SelectValue /></SelectTrigger>
          <SelectContent>{TARGETS.map((t) => <SelectItem key={t} value={String(t)}>Target: {t === 86_400 ? "1 day" : took(t)}</SelectItem>)}</SelectContent>
        </Select>
        <Label className="text-[13px] font-normal" title="Waiting at night or in the weekend doesn't count, going by the opening hours of the website"><Switch checked={prefs.hours} onCheckedChange={(hours) => set({ hours })} /> Only opening hours</Label>
      </div>

      <dl className={cn("grid gap-3 transition-opacity sm:grid-cols-2 lg:grid-cols-4", isFetching && "opacity-70")}>
        <Tile label="First response" value={took(x?.first[by] ?? null)} note={x?.first.n ? `${kind}, ${of(x.first.n, "conversation", "conversations")}` : "nobody had a first answer"} tone="blue" icon={<ToneIcon icon={Zap} />} />
        <Tile label="Time to reply" value={took(x?.reply[by] ?? null)} note={x?.reply.n ? `${kind}, each time someone waited` : "no answers"} tone="violet" icon={<ToneIcon icon={Reply} />} />
        <Tile label="Handling time" value={took(x?.handling[by] ?? null)} note={x?.handling.n ? `${kind}, active work per conversation` : "counted from now on, while a conversation is open"} tone="teal" icon={<ToneIcon icon={Timer} />} />
        <Tile label="Time to close" value={took(x?.close[by] ?? null)} note={x?.close.n ? `${kind}, ${of(x.close.n, "conversation", "conversations")} closed` : "none closed"} tone="green" icon={<ToneIcon icon={Hourglass} />} />
        <Tile label="Answered in time" value={x?.reply.n ? `${Math.round((x.in_time / x.reply.n) * 100)}%` : "–"} note={`within ${prefs.target === 86_400 ? "1 day" : took(prefs.target)}`} tone="amber" icon={<ToneIcon icon={Target} />} />
        <Tile label="Answers" value={count(x?.sent ?? 0)} note={`in ${of(x?.conversations ?? 0, "conversation", "conversations")}`} tone="violet" icon={<ToneIcon icon={MessagesSquare} />} />
        <Tile label="Closed" value={count(x?.close.n ?? 0)} note="in this period, and still closed" tone="green" icon={<ToneIcon icon={CircleCheck} />} />
        <Tile label="Rating" value={x?.rating == null ? "–" : `${x.rating.toFixed(1)} of 5`} note={`${of(x?.rated ?? 0, "person", "people")} rated`} tone="amber" icon={<ToneIcon icon={Smile} />} />
      </dl>

      <Card
        title="The team" subtitle="Click a name for only their numbers, or a heading to sort"
        action={
          <span className="flex gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Columns3 /> Columns</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {COLUMNS.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id} checked={!prefs.hidden.includes(c.id)} onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(on) => set({ hidden: on ? prefs.hidden.filter((h) => h !== c.id) : [...prefs.hidden, c.id] })}
                  >
                    {c.name}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" size="sm" disabled={rows.length === 0} onClick={download}><Download /> CSV</Button>
          </span>
        }
      >
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">Nobody answered in this period.</p> : (
          <Scroller>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="sticky left-0 bg-card py-1.5 pr-3 text-left font-medium">Person</th>
                {columns.map((c) => (
                  <th key={c.id} scope="col" aria-sort={sort.id === c.id ? (sort.up ? "ascending" : "descending") : undefined} className="py-1.5 pl-3 text-right font-medium whitespace-nowrap">
                    <button type="button" onClick={() => setSort((s) => ({ id: c.id, up: s.id === c.id && !s.up }))} className="inline-flex items-center gap-1 rounded hover:text-foreground">
                      {sort.id === c.id && (sort.up ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}{c.name}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-t">
                  <th scope="row" className="sticky left-0 bg-card py-2 pr-3 text-left font-medium">
                    <button type="button" onClick={() => onPerson(person ? null : p.id)} className="flex items-center gap-2 whitespace-nowrap hover:underline"><Face id={p.id} dot={false} />{nameOf(p.id)}</button>
                  </th>
                  {columns.map((c) => <Cell key={c.id} c={c} p={p} by={by} />)}
                </tr>
              ))}
              {!person && rows.length > 1 && (
                <tr className="border-t font-medium">
                  <th scope="row" className="sticky left-0 bg-card py-2 pr-3 text-left">Everyone</th>
                  {columns.map((c) => <Cell key={c.id} c={c} p={all} by={by} />)}
                </tr>
              )}
            </tbody>
          </Scroller>
        )}
        <details className="mt-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium">How this is counted</summary>
          <ul className="mt-2 max-w-[80ch] list-disc space-y-1 pl-4">
            <li><b>First response:</b> from their first message to the first answer, for whoever gave it.</li>
            <li><b>Time to reply:</b> from the first message someone waited on to the answer, every time. The first answer counts too.</li>
            <li><b>Handling time:</b> how long someone had the conversation in front of them and was active, per conversation they did something in. It stops after a minute without moving the mouse or typing.</li>
            <li><b>Time to close:</b> from the start to when it was closed, for whoever closed it.</li>
            <li><b>Rating:</b> of the conversations given to them.</li>
            <li>Average or median: one very slow answer pulls an average up a lot, and a median hardly.</li>
          </ul>
        </details>
      </Card>
    </>
  );
}

function Cell({ c, p, by }: { c: Column; p: Performance; by: Middle }) {
  const v = c.value(p, by);
  return <Num>{v === null ? "–" : c.show(v)}</Num>;
}
