"use client";

import { useState, useSyncExternalStore } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
} from "@dnd-kit/core";
import Link from "next/link";
import { GripVertical } from "lucide-react";
import { useCrm } from "@/components/crm/crm-context";
import { layoutCookie, layoutText, moveCard, readLayout, type Layout, type RecordKind } from "@/lib/crm/record-layout";
import { cn } from "@/lib/utils";

export type RecordCard = { title: string; body: React.ReactNode };

const COLUMNS = ["column-0", "column-1", "column-2"];
// Three beside each other, or the outer two below each other beside the middle one.
const PLACE = ["lg:col-start-1 lg:row-start-1", "lg:col-start-2 lg:row-start-1 lg:row-span-2 xl:row-span-1", "lg:col-start-1 lg:row-start-2 xl:col-start-3 xl:row-start-1"];
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function savedText(kind: RecordKind) {
  const name = `${layoutCookie(kind)}=`;
  return document.cookie.split("; ").find((c) => c.startsWith(name))?.slice(name.length) ?? "";
}

function save(kind: RecordKind, text: string) {
  const age = text ? 60 * 60 * 24 * 365 : 0;
  document.cookie = `${layoutCookie(kind)}=${text}; path=/; max-age=${age}; samesite=lax`;
  listeners.forEach((l) => l());
}

/** The column under the pointer, and the first card there whose middle is below it. */
const underPointer: CollisionDetection = ({ active, droppableContainers, droppableRects, pointerCoordinates: at }) => {
  if (!at) return [];
  const outside = (from: number, to: number, x: number) => Math.max(from - x, 0, x - to);
  const distance = (id: string) => {
    const r = droppableRects.get(id);
    // Sideways counts first. On a phone the columns are below each other.
    return r ? outside(r.left, r.right, at.x) * 10_000 + outside(r.top, r.bottom, at.y) : Infinity;
  };
  const column = COLUMNS.reduce((best, id, i) => (distance(id) < distance(COLUMNS[best]) ? i : best), 0);
  const next = droppableContainers
    .filter((c) => c.data.current?.column === column && c.id !== active.id)
    .flatMap((c) => droppableRects.get(c.id) ? [{ id: c.id, rect: droppableRects.get(c.id)! }] : [])
    .sort((a, b) => a.rect.top - b.rect.top)
    .find(({ rect }) => rect.top + rect.height / 2 > at.y);
  return [{ id: next?.id ?? COLUMNS[column] }];
};

/** The cards of a record, in the order this person dragged them into. */
export function RecordCards({ kind, saved, cards, sections }: {
  kind: RecordKind;
  saved: string;
  cards: Record<string, RecordCard>;
  /** The cards that are sections of fields. */
  sections: string[];
}) {
  const { orgSlug, isAdmin } = useCrm();
  const text = useSyncExternalStore(subscribe, () => savedText(kind), () => saved);
  const layout = readLayout(kind, text, sections);
  const shown = layout.map((column) => column.filter((card) => card in cards));
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const set = (next: Layout) => save(kind, layoutText(next));

  function drop(card: string, target: string | null) {
    setDragging(null);
    setOver(null);
    if (!target) return;
    const end = COLUMNS.indexOf(target);
    if (end >= 0) set(moveCard(layout, card, end, null));
    else set(moveCard(layout, card, layout.findIndex((c) => c.includes(target)), target));
  }

  function press(e: React.KeyboardEvent, card: string) {
    const column = shown.findIndex((c) => c.includes(card));
    const at = shown[column].indexOf(card);
    let next: Layout | null = null;
    if (e.key === "ArrowUp" && at > 0) next = moveCard(layout, card, column, shown[column][at - 1]);
    if (e.key === "ArrowDown" && at < shown[column].length - 1)
      next = moveCard(layout, card, column, shown[column][at + 2] ?? null);
    const to = column + (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0);
    if (to !== column && shown[to]) next = moveCard(layout, card, to, shown[to][at] ?? null);
    if (e.key.startsWith("Arrow")) e.preventDefault();
    if (!next) return;
    set(next);
    // In the other column it's a new button.
    requestAnimationFrame(() => document.getElementById(`move-${card}`)?.focus());
  }

  return (
    <DndContext
      id="record-cards"
      sensors={sensors}
      collisionDetection={underPointer}
      onDragStart={({ active }) => setDragging(String(active.id))}
      onDragOver={({ over }) => setOver(over ? String(over.id) : null)}
      onDragEnd={({ active, over }) => drop(String(active.id), over && String(over.id))}
      onDragCancel={() => drop("", null)}
    >
      <div className="grid items-start gap-4 p-3 md:p-5 lg:grid-cols-[20rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] xl:grid-cols-[19rem_minmax(0,1fr)_19rem] xl:grid-rows-none 2xl:grid-cols-[22rem_minmax(0,1fr)_22rem]">
        {shown.map((column, i) => (
          <Column key={i} index={i} empty={column.length === 0} dragging={!!dragging} marked={over === COLUMNS[i]}>
            {column.map((card) => (
              <Movable
                key={card}
                id={card}
                column={i}
                title={cards[card].title}
                bare={card === "activity"}
                marked={over === card && dragging !== card}
                onKeyDown={(e) => press(e, card)}
              >
                {cards[card].body}
              </Movable>
            ))}
            {i === 0 && text && !dragging && (
              <button
                type="button"
                onClick={() => save(kind, "")}
                className="rounded px-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
              >
                Put the cards back in their usual order
              </button>
            )}
            {i === 2 && isAdmin && !dragging && (
              <Link href={`/${orgSlug}/settings/crm/fields`} className="inline-block rounded px-1 text-xs text-muted-foreground hover:text-foreground hover:underline">
                Add your own fields and sections
              </Link>
            )}
          </Column>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <span className="flex w-max cursor-grabbing items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-sm font-semibold shadow-lg">
            <GripVertical className="size-3.5 text-muted-foreground" /> {cards[dragging]?.title}
          </span>
        )}
      </DragOverlay>
    </DndContext>
  );
}

const DropLine = ({ className }: { className: string }) => (
  <span aria-hidden className={cn("pointer-events-none absolute inset-x-0 h-1 rounded-full bg-primary", className)} />
);

function Column({ index, empty, dragging, marked, children }: {
  index: number;
  empty: boolean;
  dragging: boolean;
  marked: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: COLUMNS[index] });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "relative min-w-0 space-y-4",
        PLACE[index],
        empty && "min-h-24 rounded-xl border-2 border-dashed",
        empty && !dragging && "max-xl:hidden",
      )}
    >
      {empty && <p className="p-4 text-center text-xs text-muted-foreground">Drag a card here</p>}
      {children}
      {marked && <DropLine className="-bottom-2.5" />}
    </div>
  );
}

function Movable({ id, column, title, bare, marked, onKeyDown, children }: {
  id: string;
  column: number;
  title: string;
  /** Without a frame of its own: the grip goes to the right of its tabs. */
  bare: boolean;
  marked: boolean;
  onKeyDown: (e: React.KeyboardEvent) => void;
  children: React.ReactNode;
}) {
  const { setNodeRef: setGrip, listeners, isDragging } = useDraggable({ id });
  const { setNodeRef } = useDroppable({ id, data: { column } });
  return (
    <div ref={setNodeRef} data-card={id} className={cn("relative", isDragging && "opacity-40")}>
      {marked && <DropLine className="-top-2.5" />}
      {children}
      <button
        ref={setGrip}
        id={`move-${id}`}
        type="button"
        aria-label={`Move ${title}: drag, or use the arrow keys`}
        title="Drag to move"
        onPointerDown={listeners?.onPointerDown as React.PointerEventHandler | undefined}
        onKeyDown={onKeyDown}
        className={cn(
          "absolute flex h-6 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/60 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
          bare ? "top-1 right-0 w-6 hover:bg-secondary" : "top-4.5 left-px w-3.5",
        )}
      >
        <GripVertical className="size-3.5" />
      </button>
    </div>
  );
}
