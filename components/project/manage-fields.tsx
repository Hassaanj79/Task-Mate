"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Globe, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useProject } from "@/components/project/project-context";
import { useFields } from "@/components/views/use-extras";
import { createField, deleteField, updateField } from "@/lib/actions/power";
import { LABEL_COLORS } from "@/lib/constants";
import { FIELD_TYPES, fieldTypeLabel, hasOptions } from "@/lib/fields";
import { canConfigureOrg } from "@/lib/rbac";
import type { CustomField, FieldOption, FieldType } from "@/lib/database.types";

const newOption = (name: string, index: number): FieldOption => ({
  id: crypto.randomUUID().slice(0, 8),
  name,
  color: LABEL_COLORS[index % LABEL_COLORS.length],
});

/** "Fields" button in the project header. Hidden until migration 0024 is applied. */
export function ManageFields() {
  const { available } = useFields();
  const [open, setOpen] = useState(false);
  if (!available) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <SlidersHorizontal className="size-4" /> Fields
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>Custom fields</DialogTitle>
            <DialogDescription>
              Extra details on every task here, such as a customer, a cost or a stage. They show up
              in tasks and as columns in the list.
            </DialogDescription>
          </DialogHeader>
          <FieldList />
        </DialogContent>
      </Dialog>
    </>
  );
}

type Run = (action: Promise<{ error: string | null }>) => Promise<boolean>;

/** Saves a change to a field, and has every screen that shows fields read them again. */
export function useSaveField(): Run {
  const queryClient = useQueryClient();
  return async (action) => {
    const res = await action;
    if (res.error) toast.error(res.error);
    queryClient.invalidateQueries({ queryKey: ["fields"] });
    queryClient.invalidateQueries({ queryKey: ["tasks"] });
    return !res.error;
  };
}

function FieldList() {
  const { role } = useProject();
  const { fields } = useFields();
  const run = useSaveField();
  const admin = canConfigureOrg(role);
  return (
    <div className="space-y-3">
      <FieldRows fields={fields} canEdit={(f) => f.project_id !== null || admin} run={run} />
      {fields.length === 0 && (
        <p className="text-sm text-muted-foreground">No custom fields yet.</p>
      )}
      <NewField admin={admin} run={run} />
    </div>
  );
}

export function FieldRows({
  fields,
  canEdit: editable,
  run,
  note,
}: {
  fields: CustomField[];
  canEdit: (field: CustomField) => boolean;
  run: Run;
  /** More about a field, below it. */
  note?: (field: CustomField) => React.ReactNode;
}) {
  const [deleting, setDeleting] = useState<CustomField | null>(null);

  function swap(a: CustomField, b: CustomField) {
    // Positions may be equal; the neighbour's own side decides then.
    const same = Number(a.position) === Number(b.position);
    void run(
      Promise.all([
        updateField(a.id, { position: Number(b.position) }),
        updateField(b.id, { position: Number(a.position) + (same ? 1 : 0) }),
      ]).then(([x, y]) => (x.error ? x : y)),
    );
  }

  return (
    <div className="space-y-3">
      {fields.map((f, i) => {
        const can = editable(f);
        return (
          <div key={f.id} role="group" aria-label={f.name} className="space-y-2 rounded-lg border p-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                key={f.name}
                defaultValue={f.name}
                disabled={!can}
                maxLength={60}
                aria-label={`Name of ${f.name}`}
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (!name) e.target.value = f.name;
                  else if (name !== f.name)
                    void run(updateField(f.id, { name })).then((ok) => {
                      if (!ok) e.target.value = f.name;
                    });
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className="h-8 flex-1 max-sm:basis-full"
              />
              <span className="w-24 text-xs max-sm:flex-1 text-muted-foreground">{fieldTypeLabel(f.type)}</span>
              {f.project_id === null && (
                <span title="In every project">
                  <Globe aria-label="In every project" className="size-4 text-muted-foreground" />
                </span>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={`Move ${f.name} up`}
                disabled={i === 0 || !can || !editable(fields[i - 1])}
                onClick={() => swap(f, fields[i - 1])}
              >
                <ArrowUp className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={`Move ${f.name} down`}
                disabled={i === fields.length - 1 || !can || !editable(fields[i + 1])}
                onClick={() => swap(f, fields[i + 1])}
              >
                <ArrowDown className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-destructive"
                aria-label={`Delete ${f.name}`}
                disabled={!can}
                onClick={() => setDeleting(f)}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
            {hasOptions(f.type) && (
              <Options
                options={f.options}
                disabled={!can}
                onChange={(options) => run(updateField(f.id, { options }))}
              />
            )}
            {note?.(f)}
          </div>
        );
      })}

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Its values are deleted from every task
              {deleting?.project_id === null ? " in every project" : " in this project"}. This
              can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleting && void run(deleteField(deleting.id))}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Options({
  options,
  disabled = false,
  onChange,
}: {
  options: FieldOption[];
  disabled?: boolean;
  onChange: (next: FieldOption[]) => void;
}) {
  const [name, setName] = useState("");
  function add() {
    const n = name.trim();
    if (!n) return;
    setName("");
    onChange([...options, newOption(n, options.length)]);
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {options.map((o) => (
        <span key={o.id} className="flex items-center gap-1 rounded-full border py-0.5 pl-2 pr-1 text-xs">
          <span className="size-2 rounded-full" style={{ backgroundColor: o.color }} />
          {o.name}
          {!disabled && (
            <button
              type="button"
              aria-label={`Remove option ${o.name}`}
              onClick={() => onChange(options.filter((x) => x.id !== o.id))}
              className="rounded-full p-0.5 text-muted-foreground hover:text-destructive"
            >
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
          placeholder="Add option"
          aria-label="Add option"
          maxLength={60}
          className="h-7 w-28 text-xs"
        />
      )}
    </div>
  );
}

export function NewField({ admin, run }: { admin: boolean; run: Run }) {
  const { orgId, projectId } = useProject();
  const [everywhere, setEverywhere] = useState(false);
  return (
    <NewFieldForm orgId={orgId} projectId={everywhere ? null : projectId} run={run}>
      {admin && (
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={everywhere} onCheckedChange={setEverywhere} />
          Use in every project
        </label>
      )}
    </NewFieldForm>
  );
}

export function NewFieldForm({
  orgId,
  projectId,
  run,
  children,
}: {
  orgId: string;
  /** null: in every project. */
  projectId: string | null;
  run: Run;
  /** Where the field goes, if that can be chosen. */
  children?: React.ReactNode;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<FieldType>("text");
  const [options, setOptions] = useState<FieldOption[]>([]);
  const [pending, setPending] = useState(false);

  async function add() {
    setPending(true);
    const ok = await run(
      createField({ orgId, projectId, name, type, options }),
    );
    setPending(false);
    if (!ok) return;
    setName("");
    setOptions([]);
  }

  return (
    <div role="group" aria-label="New field" className="space-y-2 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New field name…"
          aria-label="New field name"
          maxLength={60}
          className="h-9 flex-1 max-sm:basis-full"
        />
        <Select value={type} onValueChange={(v) => setType(v as FieldType)}>
          <SelectTrigger className="h-9 w-36" aria-label="Field type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FIELD_TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          onClick={add}
          disabled={pending || !name.trim() || (hasOptions(type) && options.length === 0)}
        >
          <Plus className="size-4" /> Add field
        </Button>
      </div>
      {hasOptions(type) && <Options options={options} onChange={setOptions} />}
      {children}
    </div>
  );
}
