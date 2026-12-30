"use client";

import { useState } from "react";
import Link from "next/link";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { ChevronsLeftRight, ChevronsRightLeft, Columns3, List, Plus } from "lucide-react";
import { toast } from "sonner";
import { useCrm } from "@/components/crm/crm-context";
import { Badge } from "@/components/crm/parts";
import { usePeek } from "@/components/crm/peek";
import { RecordDialog } from "@/components/crm/record-dialog";
import { LoseDialog } from "@/components/crm/lose-dialog";
import { asksToWin, WinDialog, type Won } from "@/components/crm/win-dialog";
import { Toolbar, useFilters, type Filter, type Preset } from "@/components/crm/toolbar";
import { Button } from "@/components/ui/button";
import { shortDay } from "@/components/reports/format";
import { saveRecord } from "@/lib/actions/crm";
import { isOverdue } from "@/lib/dates";
import { money } from "@/lib/crm/labels";
import type { Deal, Stage } from "@/lib/crm/service";
import { stageTone, type Tone } from "@/lib/crm/tones";
import { cn } from "@/lib/utils";

type Column = { stage: Stage; deals: Deal[]; count: number; amount: number | null };

export function ViewSwitch({ view }: { view: "board" | "list" }) {
  const { orgSlug } = useCrm();
  const { search } = useFilters();
  const href = (list: boolean) => {
    const next = new URLSearchParams(list ? { view: "list" } : {});
    for (const key of ["pipeline", "q", "owner"]) if (search.get(key)) next.set(key, search.get(key)!);
    return `/${orgSlug}/crm/deals${next.size ? `?${next}` : ""}`;
  };
  return (
    <div className="flex rounded-lg bg-secondary p-0.5">
      {(
        [
          ["board", "Board", Columns3],
          ["list", "List", List],
        ] as const
      ).map(([key, label, Icon]) => (
        <Link
          key={key}
          href={href(key === "list")}
          aria-current={view === key ? "page" : undefined}
          className={cn(
            "flex h-6 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium",
            view === key ? "bg-card shadow-xs" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" /> {label}
        </Link>
      ))}
    </div>
  );
}

export function DealsBoard({
  pipelineId,
  columns,
  filters,
  presets,
}: {
  pipelineId: string;
  columns: Column[];
  filters: Filter[];
  presets: Preset[];
}) {
  const { orgSlug, canEdit } = useCrm();
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [dragging, setDragging] = useState<Deal | null>(null);
  // Where a card was dropped, until the saved data arrives.
  const [moved, setMoved] = useState<{ deal: Deal; to: string } | null>(null);
  /** What has to be asked before the move. */
  const [asking, setAsking] = useState<"lost" | "won" | null>(null);
  // Finished stages start folded up: they hold most deals and need the least attention.
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const shown = moved
    ? columns.map((c) => {
        const by = c.stage.id === moved.to ? 1 : c.stage.id === moved.deal.stage.id ? -1 : 0;
        if (!by) return c;
        const others = c.deals.filter((d) => d.id !== moved.deal.id);
        return {
          ...c,
          deals: by === 1 ? [moved.deal, ...others] : others,
          count: c.count + by,
          amount: c.amount === null ? null : c.amount + by * (moved.deal.amount ?? 0),
        };
      })
    : columns;
  const open = shown.filter((c) => c.stage.kind === "open");
  const sum = (of: "count" | "amount") => open.reduce((n, c) => n + (c[of] ?? 0), 0);

  async function move(deal: Deal, to: string, more: { lost_reason?: string } | Won = {}) {
    setAsking(null);
    const { error } = await saveRecord(orgSlug, "deal", deal.id, {
      stage: to,
      ...more,
    });
    setMoved(null);
    if (error) toast.error(error);
  }

  function stay() {
    setAsking(null);
    setMoved(null);
  }

  function drop({ active, over }: DragEndEvent) {
    setDragging(null);
    const deal = active.data.current?.deal as Deal;
    if (!over || over.id === deal.stage.id) return;
    const to = String(over.id);
    setMoved({ deal, to });
    const stage = columns.find((c) => c.stage.id === to)?.stage;
    if (stage?.kind === "lost") setAsking("lost");
    else if (asksToWin(deal, stage)) setAsking("won");
    else void move(deal, to);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar
        filters={filters}
        presets={presets}
        searchLabel="Search deals"
        summary={`${sum("count").toLocaleString("en-US")} open${columns[0]?.amount === null ? "" : ` · ${money(sum("amount"))}`}`}
      >
        <ViewSwitch view="board" />
        {canEdit && (
          <Button variant="outline" size="sm" onClick={() => setAddingTo(columns[0]?.stage.id ?? "")}>
            <Plus /> New deal
          </Button>
        )}
      </Toolbar>
      <DndContext
        id="crm-deals"
        sensors={sensors}
        onDragStart={(e) => setDragging(e.active.data.current?.deal as Deal)}
        onDragCancel={() => setDragging(null)}
        onDragEnd={drop}
      >
        <div className="flex min-h-0 flex-1 gap-2.5 overflow-x-auto p-3 md:p-5">
          {shown.map((c) => (
            <StageColumn
              key={c.stage.id}
              column={c}
              tone={stageTone(c.stage, columns.map((x) => x.stage))}
              pipelineId={pipelineId}
              folded={(c.stage.kind === "open") === flipped.has(c.stage.id)}
              onFold={() => {
                const next = new Set(flipped);
                if (!next.delete(c.stage.id)) next.add(c.stage.id);
                setFlipped(next);
              }}
              onAdd={() => setAddingTo(c.stage.id)}
            />
          ))}
        </div>
        <DragOverlay>
          {dragging && (
            <div data-tone={stageTone(dragging.stage, columns.map((x) => x.stage))}>
              <DealCard deal={dragging} lifted />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {asking === "lost" && moved && (
        <LoseDialog
          stage={columns.find((c) => c.stage.id === moved.to)!.stage}
          onClose={stay}
          onMove={(reason) => void move(moved.deal, moved.to, reason ? { lost_reason: reason } : {})}
        />
      )}
      {asking === "won" && moved && (
        <WinDialog
          deal={moved.deal}
          stage={columns.find((c) => c.stage.id === moved.to)!.stage}
          onClose={stay}
          onMove={(won) => void move(moved.deal, moved.to, won)}
        />
      )}
      {addingTo !== null && (
        <RecordDialog
          kind="deal"
          preset={{ stage: addingTo || undefined }}
          onClose={() => setAddingTo(null)}
          onSaved={() => toast.success("Deal added")}
        />
      )}
    </div>
  );
}

function StageColumn({
  column: { stage, deals, count, amount },
  tone,
  pipelineId,
  folded,
  onFold,
  onAdd,
}: {
  column: Column;
  tone: Tone;
  pipelineId: string;
  folded: boolean;
  onFold: () => void;
  onAdd: () => void;
}) {
  const { orgSlug, canEdit } = useCrm();
  const { search } = useFilters();
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const more = new URLSearchParams({ view: "list", pipeline: pipelineId, stage: stage.id });
  for (const key of ["q", "owner"]) if (search.get(key)) more.set(key, search.get(key)!);
  const over = isOver && "ring-2 ring-(--tone)";

  if (folded)
    return (
      <section ref={setNodeRef} aria-label={stage.name} data-tone={tone} className="flex shrink-0">
        <button
          type="button"
          onClick={onFold}
          aria-label={`Show ${stage.name}`}
          className={cn(
            "tone-soft flex w-10 flex-col items-center gap-2.5 rounded-xl border border-transparent py-3 text-[13px] hover:brightness-95",
            over,
          )}
        >
          <ChevronsLeftRight className="size-3.5 text-muted-foreground" />
          <span className={"tone-dot size-2 rounded-full"} />
          <span className="font-semibold [writing-mode:vertical-rl]">{stage.name}</span>
          <span className="text-xs text-muted-foreground tabular-nums [writing-mode:vertical-rl]">
            {count.toLocaleString("en-US")}
          </span>
        </button>
      </section>
    );
  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      data-tone={tone}
      className={cn("flex w-62 shrink-0 flex-col rounded-xl bg-[color-mix(in_srgb,var(--tone)_var(--tone-mix),var(--background))]", over)}
    >
      <header className="group/head rounded-t-[10px] border-t-3 border-(--tone) px-3 pt-2 pb-2">
        <div className="flex h-6 items-center gap-2">
          <h2 className="tone-text truncate text-[13px] font-semibold">{stage.name}</h2>
          <span className="tone-fill rounded-full px-1.5 text-[11px] leading-4.5 font-semibold tabular-nums">{count.toLocaleString("en-US")}</span>
          <span className="ml-auto flex">
            <Button
              variant="ghost"
              size="icon-xs"
              className="opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100"
              aria-label={`Fold up ${stage.name}`}
              onClick={onFold}
            >
              <ChevronsRightLeft />
            </Button>
            {canEdit && (
              <Button variant="ghost" size="icon-xs" aria-label={`New deal in ${stage.name}`} onClick={onAdd}>
                <Plus />
              </Button>
            )}
          </span>
        </div>
        <p className="text-xs text-muted-foreground tabular-nums">
          {amount !== null && money(amount)}
          {stage.kind === "open" && ` · ${stage.probability}% chance`}
        </p>
      </header>
      <div className="min-h-24 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
        {deals.map((d) => (
          <DraggableDeal key={d.id} deal={d} />
        ))}
        {count === 0 && <p className="py-6 text-center text-xs text-muted-foreground">{canEdit ? "Drop a deal here" : "No deals"}</p>}
        {count > deals.length && (
          <Link
            href={`/${orgSlug}/crm/deals?${more}`}
            className="block rounded-lg py-2 text-center text-xs font-medium text-muted-foreground hover:bg-card hover:text-foreground"
          >
            Show all {count.toLocaleString("en-US")}
          </Link>
        )}
      </div>
    </section>
  );
}

function DraggableDeal({ deal }: { deal: Deal }) {
  const openPeek = usePeek();
  const { canEdit } = useCrm();
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: deal.id, data: { deal }, disabled: !canEdit });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      // Without dragging it still opens the panel.
      aria-disabled={undefined}
      aria-label={`${deal.name}, ${deal.stage.name}`}
      onClick={(e) => {
        // The name is a real link, for opening in a new tab; a plain click opens the panel.
        if ((e.target as HTMLElement).closest("a") && (e.metaKey || e.ctrlKey || e.shiftKey)) return;
        openPeek({ kind: "deal", id: deal.id });
      }}
      className={cn(
        "touch-manipulation rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
        isDragging && "opacity-40",
      )}
    >
      <DealCard deal={deal} />
    </div>
  );
}

function DealCard({ deal, lifted = false }: { deal: Deal; lifted?: boolean }) {
  const { orgSlug } = useCrm();
  const with_ = deal.company?.name ?? deal.contact?.name;
  const late = deal.stage.kind === "open" && !!deal.close_date && isOverdue(deal.close_date);
  return (
    <div
      className={cn(
        "cursor-pointer rounded-lg border border-l-3 border-l-(--tone) bg-card p-3 text-[13px] shadow-xs transition hover:shadow-md",
        lifted && "rotate-1 cursor-grabbing shadow-lg",
      )}
    >
      <Link
        href={`/${orgSlug}/crm/deals/${deal.id}`}
        draggable={false}
        onClick={(e) => {
          if (!(e.metaKey || e.ctrlKey || e.shiftKey)) e.preventDefault();
        }}
        className="line-clamp-2 leading-snug font-medium break-words hover:text-primary"
      >
        {deal.name}
      </Link>
      {with_ && with_ !== deal.name && <p className="mt-0.5 truncate text-xs text-muted-foreground">{with_}</p>}
      {(deal.amount !== null || deal.close_date || deal.owner) && (
        <div className="mt-2.5 flex min-h-6 items-center gap-2 text-xs">
          {deal.amount !== null && <span className="text-[13px] font-semibold tabular-nums">{money(deal.amount)}</span>}
          {deal.close_date && deal.stage.kind === "open" && (
            <span className={late ? "font-medium text-warning" : "text-muted-foreground"} title="Expected close">
              {shortDay(deal.close_date)}
            </span>
          )}
          {deal.owner && (
            <span className="ml-auto" title={deal.owner.name}>
              <Badge id={deal.owner.id} name={deal.owner.name} size="sm" />
            </span>
          )}
        </div>
      )}
    </div>
  );
}
