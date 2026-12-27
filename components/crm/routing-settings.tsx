"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConditionsEditor, missing, PickMany, ready } from "@/components/crm/conditions";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { Badge, Pill, selectClass } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { deleteAutomation, orderRoutes, routeWaiting, saveRoute, setAvailability } from "@/lib/actions/crm-automation";
import { NO_CONDITIONS, type RouteEntity } from "@/lib/crm/query";
import type { CrmAvailability, CrmRoute } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

const TABS: { key: RouteEntity; label: string; one: string }[] = [
  { key: "lead", label: "Leads", one: "lead" },
  { key: "company", label: "Companies", one: "company" },
  { key: "deal", label: "Deals", one: "deal" },
];
export const HOW_TO_PICK = {
  turns: "Take turns",
  least: "Whoever has the least open work",
  company: "The owner of its company",
} as const;

export function RoutingSettings({ routes, availability }: { routes: CrmRoute[]; availability: CrmAvailability[] }) {
  const { orgSlug, people } = useCrm();
  const [tab, setTab] = useState(TABS[0]);
  const [form, setForm] = useState<CrmRoute | "new" | null>(null);
  const [deleting, setDeleting] = useState<CrmRoute | null>(null);
  const [busy, start] = useTransition();
  const listed = routes.filter((r) => r.entity === tab.key);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "a former member";
  const many = tab.label.toLowerCase();

  const act = (work: () => Promise<{ error: string | null }>) =>
    start(async () => {
      const { error } = await work();
      if (error) toast.error(error);
    });
  function move(i: number, by: number) {
    const ids = listed.map((r) => r.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    act(() => orderRoutes(orgSlug, ids));
  }
  const input = ({ entity, name, conditions, how, people: who, in_hours }: CrmRoute) => ({ entity, name, conditions, how, people: who, in_hours });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h1 className="text-lg font-semibold">Lead routing</h1>
          <p className="text-[13px] text-muted-foreground">
            Gives new records an owner as soon as they come in: from a form, the API or someone on the team. The first
            rule that fits and has someone free decides. Records added with an owner, and imports, are left alone.
          </p>
        </div>
        <Button size="sm" onClick={() => setForm("new")}><Plus /> Add rule</Button>
      </div>

      <div role="group" aria-label="Rules for" className="flex gap-1 border-b">
        {TABS.map((t) => (
          <button
            key={t.key} type="button" aria-pressed={t === tab} onClick={() => setTab(t)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-[13.5px] font-medium transition",
              t === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {listed.length === 0 ? (
        <div className="rounded-xl border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
          No rules yet, so new {many} have no owner until someone gives them one.
        </div>
      ) : (
        <ol className={cn("divide-y rounded-xl border bg-card transition-opacity", busy && "opacity-60")}>
          {listed.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pr-2 pl-4">
              <span className="w-4 text-[13px] text-muted-foreground tabular-nums">{i + 1}</span>
              <div className={cn("min-w-0 flex-1 basis-52", !r.enabled && "opacity-50")}>
                <p className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-medium">
                  {r.name}
                  {r.in_hours && <Pill>Working hours</Pill>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {r.conditions.rules.length === 0 ? `All ${many}` : `${r.conditions.rules.length} ${r.conditions.rules.length === 1 ? "condition" : "conditions"}`}
                  {" · "}
                  {HOW_TO_PICK[r.how]}
                  {r.how !== "company" && `: ${r.people.map(nameOf).join(", ")}`}
                </p>
              </div>
              <Switch
                aria-label={`${r.name} is on`} checked={r.enabled} disabled={busy}
                onCheckedChange={(enabled) => act(() => saveRoute(orgSlug, r.id, { ...input(r), enabled }))}
              />
              <div className="flex shrink-0">
                <Icon label={`Move ${r.name} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}><ArrowUp /></Icon>
                <Icon label={`Move ${r.name} down`} disabled={busy || i === listed.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Icon>
                <Icon label={`Edit ${r.name}`} onClick={() => setForm(r)}><Pencil /></Icon>
                <Icon label={`Delete ${r.name}`} onClick={() => setDeleting(r)}><Trash2 /></Icon>
              </div>
            </li>
          ))}
        </ol>
      )}
      {listed.some((r) => r.enabled) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
          <p className="text-[13px] text-muted-foreground">
            Use these rules once for the {many} that have no owner now, 500 at a time.
          </p>
          <Button
            variant="outline" size="sm" disabled={busy}
            onClick={() =>
              start(async () => {
                const result = await routeWaiting(orgSlug, tab.key);
                if (result.error !== null) return void toast.error(result.error);
                toast.success(result.data === 0 ? `No ${many} to give an owner` : `${result.data} ${result.data === 1 ? tab.one : many} got an owner`);
              })
            }
          >
            Assign them now
          </Button>
        </div>
      )}

      <Team availability={availability} act={act} />

      {form && <RouteDialog route={form === "new" ? null : form} entity={tab} onClose={() => setForm(null)} />}
      {deleting && (
        <ConfirmDelete
          title={`Delete the rule ${deleting.name}?`} text="Records it already gave an owner keep them."
          onClose={() => setDeleting(null)} onConfirm={() => act(() => deleteAutomation(orgSlug, "route", deleting.id))}
        />
      )}
    </div>
  );
}

function Icon({ label, ...props }: { label: string } & React.ComponentProps<typeof Button>) {
  return <Button type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} {...props} />;
}

function Team({ availability, act }: { availability: CrmAvailability[]; act: (work: () => Promise<{ error: string | null }>) => void }) {
  const { orgSlug, people } = useCrm();
  return (
    <section>
      <h2 className="text-sm font-semibold">Who can be given records</h2>
      <p className="mb-2 text-[13px] text-muted-foreground">
        Someone who&apos;s away, or has reached their limit of open leads and deals, is passed over. People can also
        mark themselves as away on the CRM&apos;s Performance page.
      </p>
      <ul className="divide-y rounded-xl border bg-card">
        {people.map((p) => {
          const a = availability.find((x) => x.user_id === p.id);
          const now = { away: a?.away ?? false, max_open: a?.max_open ?? null };
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-[13.5px]">
              <Badge id={p.id} name={p.name} size="sm" />
              <span className="min-w-0 flex-1 basis-32 truncate">{p.name}</span>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Limit
                <Input
                  key={String(now.max_open)} aria-label={`Limit for ${p.name}`} type="number" min={0} placeholder="None"
                  defaultValue={now.max_open ?? ""} className="h-7 w-20"
                  onBlur={(e) => {
                    const max_open = e.target.value === "" ? null : Math.max(0, Math.trunc(Number(e.target.value)));
                    if (max_open !== now.max_open) act(() => setAvailability(orgSlug, p.id, { ...now, max_open }));
                  }}
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Away
                <Switch aria-label={`${p.name} is away`} checked={now.away} onCheckedChange={(away) => act(() => setAvailability(orgSlug, p.id, { ...now, away }))} />
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RouteDialog({ route, entity, onClose }: { route: CrmRoute | null; entity: (typeof TABS)[number]; onClose: () => void }) {
  const { orgSlug, people } = useCrm();
  const [name, setName] = useState(route?.name ?? "");
  const [conditions, setConditions] = useState(route?.conditions ?? NO_CONDITIONS);
  const [how, setHow] = useState<CrmRoute["how"]>(route?.how ?? "turns");
  const [who, setWho] = useState(route?.people ?? []);
  const [inHours, setInHours] = useState(route?.in_hours ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const wrong = missing(conditions) ?? (how !== "company" && who.length === 0 ? "Choose who can get these records." : null);
    if (wrong) return setError(wrong);
    setBusy(true);
    const result = await saveRoute(orgSlug, route?.id ?? null, {
      entity: route?.entity ?? entity.key, name, enabled: route?.enabled ?? true, conditions: ready(conditions), how,
      people: how === "company" ? [] : who, in_hours: how !== "company" && inHours,
    });
    setBusy(false);
    if (result.error !== null) return setError(result.error);
    toast.success(route ? "Rule saved" : "Rule added");
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={save} className="grid min-w-0 gap-5">
          <DialogHeader>
            <DialogTitle>{route ? "Edit rule" : `Add a rule for ${entity.label.toLowerCase()}`}</DialogTitle>
            <DialogDescription className="sr-only">Which records it is for and who gets them.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="route-name">Name</Label>
            <Input id="route-name" autoFocus required maxLength={80} placeholder="Texas leads" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <fieldset className="min-w-0 space-y-1.5">
            <legend className="mb-1.5 text-sm font-medium">Which {entity.label.toLowerCase()}</legend>
            <ConditionsEditor
              source={entity.key} value={conditions} onChange={setConditions}
              always={`All new ${entity.label.toLowerCase()}. Put a rule like this last.`} counts={`${entity.label.toLowerCase()} fit this now`}
            />
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor="route-how">Who gets them</Label>
            <select id="route-how" className={selectClass} value={how} onChange={(e) => setHow(e.target.value as CrmRoute["how"])}>
              {Object.entries(HOW_TO_PICK).filter(([k]) => k !== "company" || entity.key !== "company").map(([k, text]) => <option key={k} value={k}>{text}</option>)}
            </select>
          </div>
          {how !== "company" && (
            <>
              <div className="space-y-1.5">
                <Label>People{how === "turns" && ", in this order"}</Label>
                <PickMany label="People" options={people.map((p) => ({ value: p.id, label: p.name }))} value={who} onChange={setWho} placeholder="Choose one or more" />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="route-hours">Only people who are working now</Label>
                  <p className="text-xs text-muted-foreground">
                    By the working hours in each person&apos;s Email notifications settings. With nobody working, the next rule decides.
                  </p>
                </div>
                <Switch id="route-hours" checked={inHours} onCheckedChange={setInHours} />
              </div>
            </>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{route ? "Save" : "Add rule"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
