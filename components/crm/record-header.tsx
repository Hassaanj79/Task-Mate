"use client";

import { useState } from "react";
import { ExternalLink, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { RecordDialog, type FormKind, type FormRecord } from "@/components/crm/record-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { deleteRecords, saveRecord } from "@/lib/actions/crm";
import type { Deal, Stage } from "@/lib/crm/service";
import { cn } from "@/lib/utils";

/** What can be done with a record, at the top of its page. */
export function RecordActions({ kind, record }: { kind: FormKind; record: FormRecord }) {
  const { orgSlug, isAdmin } = useCrm();
  const [open, setOpen] = useState<"edit" | "delete" | null>(null);
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="outline" onClick={() => setOpen("edit")}>
        <Pencil /> Edit
      </Button>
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
  const { orgSlug, pipelines } = useCrm();
  const [busy, setBusy] = useState(false);
  const [losing, setLosing] = useState<Stage | null>(null);
  const stages = pipelines.find((p) => p.id === deal.pipeline.id)?.stages ?? [];
  const now = stages.findIndex((s) => s.id === deal.stage.id);

  async function move(stage: Stage, reason?: string) {
    setBusy(true);
    const { error } = await saveRecord(orgSlug, "deal", deal.id, {
      stage: stage.id,
      ...(reason && { lost_reason: reason }),
    });
    setBusy(false);
    setLosing(null);
    if (error) toast.error(error);
  }

  return (
    <>
      <ol aria-label="Stage" className="flex shrink-0 gap-1 overflow-x-auto bg-card px-3 py-2 md:px-4">
        {stages.map((s, i) => (
          <li key={s.id} className="min-w-24 flex-1">
            <button
              type="button"
              disabled={busy || i === now}
              aria-current={i === now ? "step" : undefined}
              onClick={() => (s.kind === "lost" ? setLosing(s) : move(s))}
              className={cn(
                "w-full truncate rounded-md px-2 py-1.5 text-xs font-medium transition",
                i === now
                  ? { open: "bg-info text-white", won: "bg-success text-white", lost: "bg-foreground text-background" }[
                      s.kind
                    ]
                  : i < now && deal.stage.kind !== "lost"
                    ? "bg-info-muted text-info hover:opacity-80"
                    : "bg-secondary text-secondary-foreground hover:bg-muted",
              )}
            >
              {s.name}
            </button>
          </li>
        ))}
      </ol>
      {losing && (
        <Dialog open onOpenChange={(open) => !open && setLosing(null)}>
          <DialogContent>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void move(losing, String(new FormData(e.currentTarget).get("reason")).trim());
              }}
            >
              <DialogHeader>
                <DialogTitle>Move to {losing.name}</DialogTitle>
                <DialogDescription>Why didn&apos;t this deal work out? You can leave it empty.</DialogDescription>
              </DialogHeader>
              <Input name="reason" maxLength={1000} aria-label="Reason" autoFocus />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setLosing(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  Move deal
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function OutsideLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex max-w-full items-center gap-1 text-primary underline-offset-4 hover:underline"
    >
      <span className="truncate">{children}</span> <ExternalLink className="size-3 shrink-0" />
    </a>
  );
}
