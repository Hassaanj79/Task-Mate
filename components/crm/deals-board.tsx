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
import { Columns3, List, Plus } from "lucide-react";
import { toast } from "sonner";
import { useCrm } from "@/components/crm/crm-context";
import { useFilters } from "@/components/crm/filters";
import { selectClass } from "@/components/crm/parts";
import { RecordDialog } from "@/components/crm/record-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { shortDay } from "@/components/reports/format";
import { saveRecord } from "@/lib/actions/crm";
import { money } from "@/lib/crm/labels";
import type { Deal, Stage } from "@/lib/crm/service";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

type Column = { stage: Stage; deals: Deal[]; count: number; amount: number | null };

export function ViewSwitch({ view }: { view: "board" | "list" }) {
  const { orgSlug } = useCrm();
  const { search } = useFilters();
  const pipeline = search.get("pipeline");
  const href = (list: boolean) => {
    const next = new URLSearchParams({ ...(list && { view: "list" }), ...(pipeline && { pipeline }) });
    return `/${orgSlug}/crm/deals${next.size ? `?${next}` : ""}`;
  };
  return (
    <div className="flex rounded-lg border bg-card p-0.5">
      {(
        [
          ["board", "Board", Columns3],
          ["list", "List", List],
        ] as const
      ).map(([key, label, Icon]) => (
        <Button
          key={key}
          asChild
          size="xs"
          variant={view === key ? "secondary" : "ghost"}
          aria-current={view === key ? "page" : undefined}
        >
          <Link href={href(key === "list")}>
            <Icon /> {label}
          </Link>
        </Button>
      ))}
    </div>
  );
}

export function DealsBoard({
  pipelineId,
  columns,
  ownerOptions,
}: {
  pipelineId: string;
  columns: Column[];
  ownerOptions: { value: string; label: string }[];
}) {
  const { orgSlug, pipelines } = useCrm();
  const { search, set } = useFilters();
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [dragging, setDragging] = useState<Deal | null>(null);
  // Where a card was dropped, until the saved data arrives.
  const [moved, setMoved] = useState<{ deal: Deal; to: string } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const shown = moved
    ? columns.map((c) => {
        const amount = moved.deal.amount ?? 0;
        if (c.stage.id === moved.deal.stage.id && c.stage.id !== moved.to)
          return {
            ...c,
            deals: c.deals.filter((d) => d.id !== moved.deal.id),
            count: c.count - 1,
            amount: c.amount === null ? null : c.amount - amount,
          };
        if (c.stage.id === moved.to)
          return {
            ...c,
            deals: [moved.deal, ...c.deals.filter((d) => d.id !== moved.deal.id)],
            count: c.count + 1,
            amount: c.amount === null ? null : c.amount + amount,
          };
        return c;
      })
    : columns;

  async function drop({ active, over }: DragEndEvent) {
    setDragging(null);
    const deal = active.data.current?.deal as Deal;
    if (!over || over.id === deal.stage.id) return;
    const to = String(over.id);
    setMoved({ deal, to });
    const { error } = await saveRecord(orgSlug, "deal", deal.id, { stage: to });
    setMoved(null);
    if (error) toast.error(error);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 md:px-4">
        <select
          aria-label="Pipeline"
          className={cn(selectClass, "w-auto max-w-56 font-medium")}
          value={pipelineId}
          onChange={(e) => set({ pipeline: e.target.value })}
        >
          {pipelines.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <form
          role="search"
          key={search.get("q") ?? ""}
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: String(new FormData(e.currentTarget).get("q")).trim() || null });
          }}
        >
          <Input
            name="q"
            type="search"
            aria-label="Search deals"
            placeholder="Search deals"
            className="w-40"
            defaultValue={search.get("q") ?? ""}
          />
        </form>
        <select
          aria-label="Owner"
          className={cn(selectClass, "w-auto max-w-40")}
          value={search.get("owner") ?? ""}
          onChange={(e) => set({ owner: e.target.value || null })}
        >
          <option value="">Any owner</option>
          {ownerOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <div className="ml-auto flex items-center gap-2">
          <ViewSwitch view="board" />
          <Button size="sm" onClick={() => setAddingTo(columns[0]?.stage.id ?? "")}>
            <Plus /> New deal
          </Button>
        </div>
      </div>
      <DndContext
        id="crm-deals"
        sensors={sensors}
        onDragStart={(e) => setDragging(e.active.data.current?.deal as Deal)}
        onDragCancel={() => setDragging(null)}
        onDragEnd={drop}
      >
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3 md:p-4">
          {shown.map((c) => (
            <StageColumn key={c.stage.id} column={c} pipelineId={pipelineId} onAdd={() => setAddingTo(c.stage.id)} />
          ))}
        </div>
        <DragOverlay>{dragging && <DealCard deal={dragging} />}</DragOverlay>
      </DndContext>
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
  pipelineId,
  onAdd,
}: {
  column: Column;
  pipelineId: string;
  onAdd: () => void;
}) {
  const { orgSlug } = useCrm();
  const { search } = useFilters();
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const more = new URLSearchParams({ view: "list", pipeline: pipelineId, stage: stage.id });
  for (const key of ["q", "owner"]) if (search.get(key)) more.set(key, search.get(key)!);
  return (
    <section
      ref={setNodeRef}
      aria-label={stage.name}
      className={cn(
        "flex w-64 shrink-0 flex-col rounded-xl border bg-muted/60",
        isOver && "border-ring ring-2 ring-ring/20",
      )}
    >
      <header
        className={cn(
          "rounded-t-xl border-t-3 px-3 pt-2 pb-2",
          { open: "border-t-info", won: "border-t-success", lost: "border-t-border-strong" }[stage.kind],
        )}
      >
        <div className="flex items-center gap-2">
          <h2 className="truncate text-[13px] font-semibold">{stage.name}</h2>
          <span className="text-xs text-muted-foreground">{count.toLocaleString("en-US")}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label={`New deal in ${stage.name}`}
            onClick={onAdd}
          >
            <Plus />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {amount !== null && money(amount)}
          {stage.kind === "open" && ` · ${stage.probability}% chance`}
        </p>
      </header>
      <div className="min-h-24 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
        {deals.map((d) => (
          <DraggableDeal key={d.id} deal={d} />
        ))}
        {count > deals.length && (
          <Link
            href={`/${orgSlug}/crm/deals?${more}`}
            className="block rounded-lg py-2 text-center text-xs font-medium text-primary hover:underline"
          >
            Show all {count.toLocaleString("en-US")}
          </Link>
        )}
      </div>
    </section>
  );
}

function DraggableDeal({ deal }: { deal: Deal }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: deal.id, data: { deal } });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      aria-label={`${deal.name}, ${deal.stage.name}`}
      className={cn("touch-manipulation", isDragging && "opacity-40")}
    >
      <DealCard deal={deal} />
    </div>
  );
}

function DealCard({ deal }: { deal: Deal }) {
  const { orgSlug } = useCrm();
  return (
    <div className="cursor-grab rounded-lg border bg-card p-2.5 text-[13px] shadow-xs">
      <Link
        href={`/${orgSlug}/crm/deals/${deal.id}`}
        draggable={false}
        className="font-medium break-words hover:text-primary hover:underline"
      >
        {deal.name}
      </Link>
      {(deal.company || deal.contact) && (
        <p className="truncate text-xs text-muted-foreground">{deal.company?.name ?? deal.contact?.name}</p>
      )}
      <div className="mt-1.5 flex min-h-5 items-center gap-2 text-xs">
        {deal.amount !== null && <span className="font-semibold tabular-nums">{money(deal.amount)}</span>}
        {deal.close_date && <span className="text-muted-foreground">{shortDay(deal.close_date)}</span>}
        {deal.owner && (
          <Avatar className="ml-auto size-5" title={deal.owner.name}>
            <AvatarFallback className="text-[9px]">{initials(deal.owner.name)}</AvatarFallback>
          </Avatar>
        )}
      </div>
    </div>
  );
}
