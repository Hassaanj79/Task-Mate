"use client";

import { useState } from "react";
import { useCrm } from "@/components/crm/crm-context";
import { FieldInput, startValues, toInput, type FormKind, type FormRecord, type Preset, type Value } from "@/components/crm/fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { saveRecord } from "@/lib/actions/crm";
import { shownFields } from "@/lib/crm/fields";

/** Render it only while it's open, so every opening starts afresh. */
export function RecordDialog({
  kind,
  record = null,
  preset = {},
  onClose,
  onSaved,
}: {
  kind: FormKind;
  /** The record to edit, or null for a new one. */
  record?: FormRecord | null;
  preset?: Preset;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const crm = useCrm();
  const [start] = useState(() => startValues(kind, record, preset, crm));
  const [values, setValues] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: string, value: Value) => setValues((v) => ({ ...v, [key]: value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const input = toInput(kind, values, record ? start : null, crm);
    if (record && Object.keys(input).length === 0) return onClose();
    setBusy(true);
    setError(null);
    const result = await saveRecord(crm.orgSlug, kind, record?.id ?? null, input);
    setBusy(false);
    if (result.error !== null) return setError(result.error);
    onClose();
    onSaved?.(result.data.id);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{record ? `Edit ${kind}` : `New ${kind}`}</DialogTitle>
            <DialogDescription className="sr-only">Details of the {kind}.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {shownFields(kind, crm.fields, kind === "contact" ? (values.lifecycle as string) : undefined).filter((f) => !f.rules).map((f) => (
              <div key={f.key} className={f.wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
                <label htmlFor={`crm-${f.key}`} className="mb-1.5 block text-sm font-medium">
                  {f.label}
                  {f.required && <span className="text-destructive"> *</span>}
                </label>
                <FieldInput field={f} value={values[f.key]} onChange={(v) => set(f.key, v)} />
              </div>
            ))}
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {record ? "Save" : `Add ${kind}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
