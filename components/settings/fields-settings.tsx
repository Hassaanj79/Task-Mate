"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FieldRows, NewFieldForm, useSaveField } from "@/components/project/manage-fields";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { canConfigureOrg, canWrite } from "@/lib/rbac";
import type { CustomField, OrgRole } from "@/lib/database.types";

/** A form that asks for a field. */
export type FieldUse = { fieldId: string; formId: string; projectId: string; title: string };

const EVERYWHERE = "all";

/** Every custom field of the workspace, by project. */
export function FieldsSettings({
  orgId,
  orgSlug,
  role,
  fields,
  projects,
  uses,
}: {
  orgId: string;
  orgSlug: string;
  role: OrgRole;
  /** null when they couldn't be read. */
  fields: CustomField[] | null;
  projects: { id: string; name: string }[];
  uses: FieldUse[];
}) {
  const router = useRouter();
  const save = useSaveField();
  const admin = canConfigureOrg(role);
  const writable = canWrite(role);
  const [where, setWhere] = useState(admin ? EVERYWHERE : (projects[0]?.id ?? ""));

  const run: typeof save = async (action) => {
    const ok = await save(action);
    router.refresh();
    return ok;
  };

  const groups = [
    { id: null as string | null, name: "In every project" },
    ...projects,
  ]
    .map((g) => ({ ...g, fields: (fields ?? []).filter((f) => f.project_id === g.id) }))
    .filter((g) => g.fields.length > 0);

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-[21px] font-semibold tracking-[-0.025em]">Fields</h1>
        <p className="text-[13px] text-muted-foreground">
          Extra details on tasks, such as a device, a cost or a stage. You fill them in on each task,
          and any form in the same project can ask for them: open the form and pick the field under
          “Your task fields”.
        </p>
      </div>

      {fields === null ? (
        <p role="alert" className="text-sm text-muted-foreground">
          The fields couldn&apos;t be loaded. Reload the page to try again.
        </p>
      ) : (
        <>
          {writable && where && (
            <section aria-label="Add a field" className="rounded-xl border bg-card p-4 [&>div]:border-t-0 [&>div]:pt-0">
              <NewFieldForm orgId={orgId} projectId={where === EVERYWHERE ? null : where} run={run}>
                <label className="flex items-center gap-2 text-sm">
                  Use in
                  <Select value={where} onValueChange={setWhere}>
                    <SelectTrigger className="h-9 min-w-0 max-w-72" aria-label="Use in">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {admin && <SelectItem value={EVERYWHERE}>Every project</SelectItem>}
                      {projects.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
              </NewFieldForm>
            </section>
          )}

          {groups.map((g) => (
            <section key={g.id ?? EVERYWHERE} aria-label={g.name} className="space-y-2">
              <h2 className="text-sm font-semibold">{g.name}</h2>
              <FieldRows
                fields={g.fields}
                canEdit={(f) => (f.project_id === null ? admin : writable)}
                run={run}
                note={(f) => (
                  <UsedIn orgSlug={orgSlug} uses={uses.filter((u) => u.fieldId === f.id)} />
                )}
              />
            </section>
          ))}
          {groups.length === 0 && (
            <p className="text-sm text-muted-foreground">No custom fields yet.</p>
          )}
        </>
      )}
    </div>
  );
}

function UsedIn({ orgSlug, uses }: { orgSlug: string; uses: FieldUse[] }) {
  if (uses.length === 0)
    return <p className="text-xs text-muted-foreground">Not in a form yet</p>;
  return (
    <p className="text-xs text-muted-foreground">
      Asked in{" "}
      {uses.map((u, i) => (
        <span key={u.formId}>
          {i > 0 && ", "}
          <Link
            href={`/${orgSlug}/projects/${u.projectId}/forms/${u.formId}`}
            className="font-medium text-primary hover:underline"
          >
            {u.title}
          </Link>
        </span>
      ))}
    </p>
  );
}
