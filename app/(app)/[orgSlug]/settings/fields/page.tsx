import { requireModule } from "@/lib/auth";
import { roleIn } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/server";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { FieldsSettings, type FieldUse } from "@/components/settings/fields-settings";
import type { Question } from "@/lib/forms/types";

export default async function FieldsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const org = await requireModule(orgSlug, "tasks");
  const supabase = await createClient();

  // Without the forms' migration (0040) there are simply no forms to name.
  const [fields, projects, forms] = await Promise.all([
    supabase.from("custom_fields").select("*").eq("org_id", org.id).order("position").order("created_at"),
    supabase
      .from("projects")
      .select("id, name")
      .eq("org_id", org.id)
      .eq("archived", false)
      .order("created_at", { ascending: true }),
    supabase.from("forms").select("id, title, project_id, questions").eq("org_id", org.id).order("title"),
  ]);

  const uses: FieldUse[] = (forms.data ?? []).flatMap((f) =>
    ((f.questions ?? []) as Question[])
      .filter((q) => q.to === "field" && q.field_id)
      .map((q) => ({ fieldId: q.field_id!, formId: f.id, projectId: f.project_id, title: f.title })),
  );

  return (
    <SettingsLayout>
      <FieldsSettings
        orgId={org.id}
        orgSlug={orgSlug}
        role={roleIn(org, "tasks")}
        fields={fields.error ? null : fields.data}
        projects={projects.data ?? []}
        uses={uses}
      />
    </SettingsLayout>
  );
}
