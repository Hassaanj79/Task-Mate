import { deliverNews } from "@/lib/push/ping";
import { createClient } from "@/lib/supabase/client";
import type { AutomationDraft, AutomationRun, AutomationTest, Form, FormAccess, FormAutomation, FormFolder, FormMember, FormRole, FormSubmission } from "@/lib/forms/types";

// Forms are read and changed straight from the browser: the database's rules
// (migrations 0040 and 0042) decide who may.

export type OpenForm = Form & { my_role: FormAccess };
export type FormRow = OpenForm & { answers: number; project: { id: string; name: string } | null };

export const formKeys = {
  list: (orgId: string) => ["forms", orgId] as const,
  folders: (orgId: string) => ["form-folders", orgId] as const,
  members: (id: string) => ["form", id, "members"] as const,
  one: (id: string) => ["form", id] as const,
  answers: (id: string) => ["form", id, "answers"] as const,
  automations: (id: string) => ["form", id, "automations"] as const,
  runs: (automationId: string) => ["form-automation-runs", automationId] as const,
};

/** A table or column isn't there: the migrations haven't been applied. */
const notSetUp = (code: string | undefined) => code === "PGRST205" || code === "42P01" || code === "42703";

/** Every form the person can see, newest first; null before migration 0042. */
export async function fetchForms(orgId: string): Promise<FormRow[] | null> {
  const { data, error } = await createClient()
    .from("forms")
    .select("*, my_role, form_submissions(count), project:projects(id, name)")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false });
  if (notSetUp(error?.code)) return null;
  if (error) throw error;
  return (data ?? []).map((row) => {
    const { form_submissions, ...form } = row as unknown as FormRow & { form_submissions: { count: number }[] };
    return { ...form, answers: form_submissions[0]?.count ?? 0 };
  });
}

export async function fetchForm(id: string): Promise<OpenForm | null> {
  const { data, error } = await createClient().from("forms").select("*, my_role").eq("id", id).maybeSingle();
  if (error?.code === "22P02" || notSetUp(error?.code)) return null;
  if (error) throw error;
  return data as unknown as OpenForm | null;
}

export async function fetchFolders(orgId: string): Promise<FormFolder[]> {
  const { data, error } = await createClient().from("form_folders").select("*").eq("org_id", orgId).order("name");
  if (notSetUp(error?.code)) return [];
  if (error) throw error;
  return data;
}

export async function createFolder(orgId: string, name: string): Promise<{ id: string } | { error: string }> {
  const { data, error } = await createClient().from("form_folders").insert({ org_id: orgId, name }).select("id").single();
  return error ? { error: "The folder couldn't be made. Try again." } : { id: data.id };
}

export async function renameFolder(id: string, name: string): Promise<string | null> {
  const { data, error } = await createClient().from("form_folders").update({ name }).eq("id", id).select("id");
  return error || !data.length ? "The folder couldn't be renamed." : null;
}

export async function deleteFolder(id: string): Promise<string | null> {
  const { data, error } = await createClient().from("form_folders").delete().eq("id", id).select("id");
  return error || !data.length ? "Only its maker and workspace admins can delete this folder." : null;
}

export async function fetchFormMembers(id: string): Promise<FormMember[]> {
  const { data, error } = await createClient().from("form_members").select("*").eq("form_id", id).order("created_at");
  if (error) throw error;
  return data;
}

const words = (error: { code?: string; message: string } | null) =>
  !error ? null : error.code === "P0001" || error.code === "42501" ? error.message : "That didn't work. Try again.";

export async function setFormAccess(id: string, access: Form["access"], role: FormRole) {
  const { error } = await createClient().rpc("set_form_access", { p_form: id, p_access: access, p_role: role });
  return words(error);
}

/** A null role takes the person off the list. */
export async function shareForm(id: string, userId: string, role: FormRole | null) {
  const { error } = await createClient().rpc("share_form", { p_form: id, p_user: userId, p_role: role });
  if (!error) deliverNews();
  return words(error);
}

export async function fetchAnswers(formId: string) {
  const { data, count, error } = await createClient()
    .from("form_submissions")
    .select("*", { count: "exact" })
    .eq("form_id", formId)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw error;
  return { rows: (data ?? []) as FormSubmission[], total: count ?? 0 };
}

export async function createForm(
  form: Pick<Form, "org_id" | "project_id" | "title"> & Partial<Form>,
): Promise<{ id: string } | { error: string }> {
  const { data, error } = await createClient().from("forms").insert(form).select("id").single();
  return error ? { error: error.message } : { id: data.id };
}

/** An error in words, or null. */
export async function updateForm(id: string, patch: Partial<Form>): Promise<string | null> {
  const { data, error } = await createClient().from("forms").update(patch).eq("id", id).select("id");
  return error ? error.message : data.length ? null : "You can't change this form.";
}

export async function deleteForm(id: string): Promise<string | null> {
  const { data, error } = await createClient().from("forms").delete().eq("id", id).select("id");
  return error ? error.message : data.length ? null : "You can't delete this form.";
}

/** null before migration 0067. */
export async function fetchAutomations(formId: string): Promise<FormAutomation[] | null> {
  const { data, error } = await createClient().from("form_automations").select("*").eq("form_id", formId).order("created_at");
  if (notSetUp(error?.code)) return null;
  if (error) throw error;
  return data;
}

/** An error in words, or null. */
export async function saveAutomation(formId: string, id: string | null, draft: AutomationDraft): Promise<string | null> {
  const table = createClient().from("form_automations");
  const { data, error } = await (id ? table.update(draft).eq("id", id) : table.insert({ form_id: formId, ...draft })).select("id");
  return words(error) ?? (data?.length ? null : "You can't change this form.");
}

export async function switchAutomation(id: string, enabled: boolean): Promise<string | null> {
  const { data, error } = await createClient().from("form_automations").update({ enabled }).eq("id", id).select("id");
  return words(error) ?? (data?.length ? null : "You can't change this form.");
}

export async function deleteAutomation(id: string): Promise<string | null> {
  const { data, error } = await createClient().from("form_automations").delete().eq("id", id).select("id");
  return words(error) ?? (data?.length ? null : "You can't change this form.");
}

export async function fetchRuns(automationId: string): Promise<AutomationRun[]> {
  const { data, error } = await createClient()
    .from("form_automation_runs")
    .select("*")
    .eq("automation_id", automationId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return data;
}

/** Migration 0068. */
export async function testAutomation(id: string, onlyMe: boolean): Promise<AutomationTest | { error: string }> {
  const { data, error } = await createClient().rpc("test_form_automation", { p_automation: id, p_only_me: onlyMe });
  if (error?.code === "PGRST202") return { error: "Test runs aren't set up yet. Migration 0068 needs to be applied." };
  if (error) return { error: words(error)! };
  deliverNews();
  return data;
}
