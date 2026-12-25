"use server";

import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { LAYOUTS, viewFromRecord, viewToRecord, type Layout } from "@/lib/view-config";
import type { SavedView } from "@/lib/database.types";

type Fields = {
  name?: string;
  layout?: Layout;
  config?: Record<string, string>;
  shared?: boolean;
};

// Only known fields, in their canonical form.
function clean(input: Fields): { error: string } | { error: null; fields: Fields } {
  const fields: Fields = {};
  if (input.name !== undefined) {
    const name = String(input.name).trim();
    if (!name) return { error: "Give the view a name." };
    if (name.length > 60) return { error: "Use 60 characters or fewer for the name." };
    fields.name = name;
  }
  if (input.layout !== undefined) {
    if (!LAYOUTS.includes(input.layout)) return { error: "Unknown layout." };
    fields.layout = input.layout;
  }
  if (input.config !== undefined) fields.config = viewToRecord(viewFromRecord(input.config));
  if (input.shared !== undefined) fields.shared = input.shared === true;
  return { error: null, fields };
}

export async function createView(
  orgId: string,
  projectId: string,
  input: Required<Fields>,
): Promise<{ error: string } | { error: null; view: SavedView }> {
  const user = await requireUser();
  const res = clean(input);
  if (res.error !== null) return res;
  const { name, layout, config, shared } = res.fields as Required<Fields>;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_views")
    .insert({
      org_id: orgId,
      project_id: projectId,
      name,
      layout,
      config,
      shared,
      created_by: user.id,
    })
    .select("*")
    .single();
  if (error) return { error: error.message };
  return { error: null, view: data };
}

export async function updateView(id: string, input: Fields) {
  await requireUser();
  const res = clean(input);
  if (res.error !== null) return res;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_views")
    .update(res.fields)
    .eq("id", id)
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "You can't change this view." };
  return { error: null };
}

export async function deleteView(id: string) {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saved_views")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "You can't delete this view." };
  return { error: null };
}
