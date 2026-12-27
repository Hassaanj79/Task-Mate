"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Arrange, PickList } from "@/components/crm/arrange";
import { HomeChart } from "@/components/crm/home-chart";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { Notice } from "@/components/reports/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { previewReport, setHome } from "@/lib/actions/crm-reports";
import {
  blockOf, chartOf, HOME_BLOCKS, keyOf, reportLooks, resultKey, SPAN, type DraftBlock, type HomeBlockType, type Look,
} from "@/lib/crm/home-blocks";
import { describe, queryFields, READY } from "@/lib/crm/query";
import type { ReportResult } from "@/lib/crm/reports";
import type { CrmReport, HomeBlock } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

/** People put together their own home page; admins also the one for everyone, or for one person. */
export function HomeEditor({ target, isAdmin, own, special, blocks, standard, results, reports }: {
  /** Whose: null is everyone. */
  target: string | null;
  isAdmin: boolean;
  /** They, or everyone, already have one that isn't the standard one. */
  own: boolean;
  /** Who has their own. */
  special: string[];
  blocks: HomeBlock[];
  /** The blocks as they come. */
  standard: Record<HomeBlockType, React.ReactNode>;
  /** The numbers of blocks shown another way, by resultKey. Text: why there are none. */
  results: Record<string, ReportResult | string>;
  reports: CrmReport[];
}) {
  const { orgSlug, me, people, fields } = useCrm();
  const router = useRouter();
  const [draft, setDraft] = useState<DraftBlock[]>(blocks);
  const [numbers, setNumbers] = useState(results);
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [busy, setBusy] = useState(false);
  const home = `/${orgSlug}/crm`;
  const changed = JSON.stringify(draft) !== JSON.stringify(blocks);
  const mine = target === me;
  const known = new Map(reports.map((r) => [r.id, r]));
  const person = people.find((p) => p.id === target)?.name;

  const nameOf = (b: DraftBlock) =>
    b.type === "report" ? (reports.find((r) => r.id === b.report_id)?.name ?? "Report")
    : b.type === "ready" ? READY.find((r) => r.key === b.key)!.name
    : HOME_BLOCKS[b.type].name;
  async function save(value: DraftBlock[] | null) {
    setBusy(true);
    const { error } = await setHome(orgSlug, target, value);
    setBusy(false);
    if (error) return void toast.error(error);
    toast.success(mine ? "Your home page is saved" : target ? `${person}'s home page is saved` : "The home page is saved for everyone");
    router.push(home);
  }
  const move = (i: number, by: number) => {
    const next = [...draft];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setDraft(next);
  };
  /** Gets the numbers for a block that is new, or now shown another way. */
  async function load(b: DraftBlock) {
    const chart = chartOf(b, known);
    if (!chart || numbers[resultKey(b, chart)]) return;
    const res = await previewReport(orgSlug, chart.def);
    setNumbers((all) => ({ ...all, [resultKey(b, chart)]: res.error ?? res.data! }));
  }
  const add = (b: DraftBlock) => {
    setDraft([...draft, b]);
    setAdding(false);
    void load(b);
  };
  const looksOf = (b: DraftBlock) => {
    if (b.type !== "report" && b.type !== "ready") return { value: b.show ?? blockOf(b.type).looks[0], options: blockOf(b.type).looks };
    const def = b.type === "report" ? known.get(b.report_id)!.definition : READY.find((r) => r.key === b.key)!.def;
    return { value: b.show ?? ("" as const), options: reportLooks(def, fields), any: "As in the report" };
  };
  const showAs = (i: number, look: Look | "") => {
    const b = { ...draft[i] };
    delete b.show;
    const comes = b.type !== "report" && b.type !== "ready" ? blockOf(b.type).looks[0] : "";
    // A chart doesn't fit where one number did.
    const next: DraftBlock = {
      ...b, ...(look && look !== comes && { show: look }),
      width: b.width === 1 && look !== "number" && look !== comes ? 2 : b.width,
    };
    setDraft(draft.map((x, j) => (j === i ? next : x)));
    void load(next);
  };
  const preview = (b: DraftBlock) => {
    const chart = chartOf(b, known);
    if (!chart) return b.type === "report" || b.type === "ready" ? null : standard[b.type];
    return <HomeChart chart={chart} result={numbers[resultKey(b, chart)] ?? "Loading…"} base={home} />;
  };
  const on = new Set(draft.map(keyOf));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        {!isAdmin && <h1 className="min-w-0 flex-1 basis-40 text-sm font-semibold">Your home page</h1>}
        {isAdmin && <label className="flex min-w-0 flex-1 basis-64 items-center gap-2 text-sm font-medium">
          <span className="shrink-0">Home page of</span>
          <select
            className={cn(selectClass, "max-w-64")} value={target ?? "all"}
            onChange={(e) => {
              if (changed && !window.confirm("Leave without saving your changes?")) return;
              router.push(`${home}?edit=${e.target.value}`);
            }}
          >
            <option value="all">Everyone</option>
            <optgroup label="Only for">
              {[...people].sort((a, b) => Number(b.id === me) - Number(a.id === me)).map((p) => <option key={p.id} value={p.id}>{p.id === me ? "Me" : p.name}{p.id !== me && special.includes(p.id) ? " (has their own)" : ""}</option>)}
            </optgroup>
          </select>
        </label>}
        {own && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setResetting(true)}>{target ? "Use everyone's" : "Back to standard"}</Button>}
        <Button variant="outline" size="sm" onClick={() => setAdding(true)}><Plus /> Add</Button>
        <Button variant="outline" size="sm" onClick={() => router.push(home)}>Cancel</Button>
        <Button size="sm" disabled={busy || (!changed && (own || !target))} onClick={() => save(draft)}>Save</Button>
        <p className="basis-full text-xs text-muted-foreground">
          {mine
            ? `Only you get this one${own ? "" : ", once you save it. Until then you have the same one as everyone"}.`
            : target
            ? `Only ${person} gets this one${own ? "" : ", once you save it"}.`
            : special.length > 0
              ? `For everyone except the ${special.length === 1 ? "person" : `${special.length} people`} with their own.`
              : "For everyone. Choose a person to give them their own."}{" "}
          {mine ? "Use the menu under a block to show it as a number, a chart or a table." : "You see your own numbers here; they see theirs."}
        </p>
      </div>
      {draft.length === 0 && <Notice>Nothing on the home page.</Notice>}
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        {draft.map((b, i) => (
          <section key={keyOf(b)} aria-label={nameOf(b)} className={cn("flex min-w-0 flex-col rounded-xl border border-dashed p-2", SPAN[b.width])}>
            <div inert className="min-h-0 flex-1">
              {preview(b)}
            </div>
            <Arrange
              name={nameOf(b)} width={b.width} first={i === 0} last={i === draft.length - 1}
              look={looksOf(b).options.length > 1 ? { ...looksOf(b), onChange: (look) => showAs(i, look) } : undefined} onMove={(by) => move(i, by)}
              onWidth={(width) => setDraft(draft.map((x, j) => (j === i ? { ...x, width } : x)))}
              onRemove={() => setDraft(draft.filter((_, j) => j !== i))}
            />
          </section>
        ))}
      </div>
      {resetting && (
        <ConfirmDelete
          title={mine ? "Go back to everyone's home page?" : target ? `Remove ${person}'s own home page?` : "Go back to the standard home page?"}
          text={mine ? "What you put together for yourself is lost." : target ? "They get the same one as everyone else." : "What you put together for everyone is lost. People with their own keep it."}
          onClose={() => setResetting(false)} onConfirm={() => save(null)}
        />
      )}
      {adding && (
        <Dialog open onOpenChange={(open) => !open && setAdding(false)}>
          <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Add to the home page</DialogTitle>
              <DialogDescription>{mine ? "A ready-made report you add is saved as a report of your own." : "Whoever has this home page will see the reports on it too."}</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 space-y-4 overflow-y-auto">
              <PickList
                title="From the CRM"
                items={(Object.keys(HOME_BLOCKS) as HomeBlockType[]).filter((t) => !on.has(t))
                  .map((type) => ({ key: type, name: HOME_BLOCKS[type].name, add: () => add({ type, width: HOME_BLOCKS[type].width }) }))}
              />
              <PickList
                title="Saved reports"
                items={reports.filter((r) => !on.has(r.id)).map((r) => ({
                  key: r.id, name: r.name, note: describe(r.definition, queryFields(r.definition.source, fields)),
                  add: () => add({ type: "report", report_id: r.id, width: r.definition.chart === "number" ? 1 : 2 }),
                }))}
              />
              <PickList
                title="Ready-made reports"
                items={READY.filter((r) => !on.has(`ready:${r.key}`)).map((r) => ({
                  key: r.key, name: r.name, note: describe(r.def, queryFields(r.def.source, fields)),
                  add: () => add({ type: "ready", key: r.key, width: r.width }),
                }))}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
