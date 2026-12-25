"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { Card } from "@/components/reports/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deletePipeline, savePipeline } from "@/lib/actions/crm";
import { KIND } from "@/lib/crm/labels";
import type { Pipeline } from "@/lib/crm/service";
import type { StageKind } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

type Row = { key: string; id?: string; name: string; kind: StageKind; probability: number };
let nextKey = 0;
const blank = (kind: StageKind = "open", name = ""): Row => ({
  key: `new-${nextKey++}`,
  name,
  kind,
  probability: kind === "won" ? 100 : 0,
});

export function PipelineSettings() {
  const { pipelines } = useCrm();
  const [adding, setAdding] = useState(false);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-4">
      <div className="max-w-3xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] text-muted-foreground">
            A pipeline is the list of stages a deal goes through. Only admins can change them.
          </p>
          <Button size="sm" disabled={adding} onClick={() => setAdding(true)}>
            <Plus /> New pipeline
          </Button>
        </div>
        {adding && <Editor pipeline={null} onDone={() => setAdding(false)} />}
        {/* Starts afresh once what's saved has changed. */}
        {pipelines.map((p) => (
          <Editor key={JSON.stringify(p)} pipeline={p} />
        ))}
      </div>
    </div>
  );
}

function Editor({ pipeline, onDone }: { pipeline: Pipeline | null; onDone?: () => void }) {
  const { orgSlug } = useCrm();
  const [name, setName] = useState(pipeline?.name ?? "");
  const [rows, setRows] = useState<Row[]>(
    () => pipeline?.stages.map((s) => ({ ...s, key: s.id })) ?? [blank("open", "New"), blank("won", "Won"), blank("lost", "Lost")],
  );
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const change = (key: string, patch: Partial<Row>) =>
    setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  function move(i: number, by: number) {
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setRows(next);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const stages = rows.map(({ id, name, kind, probability }) => ({ ...(id && { id }), name, kind, probability }));
    const { error } = await savePipeline(orgSlug, pipeline?.id ?? null, { name, stages });
    setBusy(false);
    if (error) return toast.error(error);
    toast.success("Pipeline saved");
    onDone?.();
  }

  return (
    <Card title={pipeline?.name ?? "New pipeline"}>
      <form onSubmit={save} className="space-y-3">
        <Input
          aria-label="Pipeline name"
          placeholder="Pipeline name"
          required
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.key} className="flex flex-wrap items-center gap-1.5">
              <Input
                aria-label={`Stage ${i + 1} name`}
                placeholder="Stage name"
                required
                maxLength={80}
                className="min-w-40 flex-1"
                value={r.name}
                onChange={(e) => change(r.key, { name: e.target.value })}
              />
              <select
                aria-label={`Stage ${i + 1} meaning`}
                className={cn(selectClass, "w-24")}
                value={r.kind}
                onChange={(e) => {
                  const kind = e.target.value as StageKind;
                  change(r.key, { kind, probability: { open: r.probability, won: 100, lost: 0 }[kind] });
                }}
              >
                {Object.entries(KIND).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <span className="flex items-center gap-1 text-[13px] text-muted-foreground">
                <Input
                  type="number"
                  aria-label={`Stage ${i + 1} chance of winning, in percent`}
                  min={0}
                  max={100}
                  required
                  disabled={r.kind !== "open"}
                  className="w-18"
                  value={r.probability}
                  onChange={(e) => change(r.key, { probability: Number(e.target.value) })}
                />
                %
              </span>
              <Button type="button" variant="ghost" size="icon-xs" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Move down"
                disabled={i === rows.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove stage ${r.name || i + 1}`}
                disabled={rows.length === 1}
                onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={rows.length >= 30} onClick={() => setRows([...rows, blank()])}>
            <Plus /> Add stage
          </Button>
          <span className="ml-auto" />
          {pipeline ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => setDeleting(true)}>
              Delete pipeline
            </Button>
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" disabled={busy}>
            Save
          </Button>
        </div>
      </form>
      {deleting && pipeline && (
        <ConfirmDelete
          title={`Delete ${pipeline.name}?`}
          text="This only works once it has no deals in it."
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            const { error } = await deletePipeline(orgSlug, pipeline.id);
            if (error) toast.error(error);
          }}
        />
      )}
    </Card>
  );
}
