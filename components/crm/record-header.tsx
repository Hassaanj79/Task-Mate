"use client";

import { useState } from "react";
import { Check, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import type { FormKind, FormRecord } from "@/components/crm/fields";
import { LoseDialog } from "@/components/crm/lose-dialog";
import { RecordDialog } from "@/components/crm/record-dialog";
import { asksToWin, WinDialog, type Won } from "@/components/crm/win-dialog";
import { Button } from "@/components/ui/button";
import { deleteRecords, saveRecord } from "@/lib/actions/crm";
import type { Deal, Stage } from "@/lib/crm/service";
import { stageTone } from "@/lib/crm/tones";
import { cn } from "@/lib/utils";

/** What can be done with a record, at the top of its page. */
export function RecordActions({ kind, record }: { kind: FormKind; record: FormRecord }) {
  const { orgSlug, isAdmin, canEdit } = useCrm();
  const [open, setOpen] = useState<"edit" | "delete" | null>(null);
  return (
    <div className="flex gap-2">
      {canEdit && (
        <Button size="sm" variant="outline" onClick={() => setOpen("edit")}>
          <Pencil /> Edit
        </Button>
      )}
      {isAdmin && (
        <Button size="sm" variant="outline" aria-label={`Delete this ${kind}`} onClick={() => setOpen("delete")}>
          <Trash2 />
        </Button>
      )}
      {open === "edit" && <RecordDialog kind={kind} record={record} onClose={() => setOpen(null)} />}
      {open === "delete" && (
        <ConfirmDelete
          title={`Delete ${record.name}?`}
          text="It can't be brought back. The change log keeps what it contained."
          onClose={() => setOpen(null)}
          onConfirm={async () => {
            const result = await deleteRecords(orgSlug, kind, [record.id], true);
            if (result?.error) toast.error(result.error);
          }}
        />
      )}
    </div>
  );
}

/** The stages of the deal's pipeline; choosing one moves the deal. */
export function StageBar({ deal }: { deal: Deal }) {
  const { orgSlug, pipelines, canEdit } = useCrm();
  const [busy, setBusy] = useState(false);
  const [losing, setLosing] = useState<Stage | null>(null);
  const [winning, setWinning] = useState<Stage | null>(null);
  const stages = pipelines.find((p) => p.id === deal.pipeline.id)?.stages ?? [];
  const now = stages.findIndex((s) => s.id === deal.stage.id);

  async function move(stage: Stage, more: { lost_reason?: string } | Won = {}) {
    setBusy(true);
    const { error } = await saveRecord(orgSlug, "deal", deal.id, {
      stage: stage.id,
      ...more,
    });
    setBusy(false);
    setLosing(null);
    // What was pasted stays there to put right.
    if (error) toast.error(error);
    else setWinning(null);
  }

  return (
    <>
      <ol aria-label="Stage" className="flex shrink-0 gap-1 overflow-x-auto">
        {stages.map((s, i) => {
          const done = i < now && deal.stage.kind !== "lost" && s.kind === "open";
          return (
            <li key={s.id} data-tone={stageTone(s, stages)} className="min-w-max flex-1">
              <button
                type="button"
                disabled={busy || i === now || !canEdit}
                aria-current={i === now ? "step" : undefined}
                onClick={() => (s.kind === "lost" ? setLosing(s) : asksToWin(deal, s) ? setWinning(s) : move(s))}
                className={cn(
                  "flex h-8 w-full items-center justify-center gap-1 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition",
                  i === now
                    ? "tone-strong shadow-sm"
                    : cn("tone-soft", canEdit && "hover:brightness-95"),
                )}
              >
                {done && <Check className="size-3" />}
                {s.name}
              </button>
            </li>
          );
        })}
      </ol>
      {losing && (
        <LoseDialog stage={losing} busy={busy} onClose={() => setLosing(null)} onMove={(reason) => void move(losing, reason ? { lost_reason: reason } : {})} />
      )}
      {winning && (
        <WinDialog
          deal={deal}
          stage={winning}
          busy={busy}
          onClose={() => setWinning(null)}
          onMove={(won) => void move(winning, won)}
        />
      )}
    </>
  );
}
