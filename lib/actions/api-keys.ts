"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { generateApiKey } from "@/lib/api/auth";

// RLS only lets owners and admins create, see or delete keys.
export async function createApiKey(
  orgId: string,
  orgSlug: string,
  input: { name: string; canWrite: boolean },
): Promise<{ error: string } | { error: null; key: string }> {
  const user = await requireUser();
  const name = String(input.name ?? "").trim();
  if (!name || name.length > 60) return { error: "Give the key a name, up to 60 characters." };

  const { key, hash, prefix } = generateApiKey();
  const supabase = await createClient();
  const { error } = await supabase.from("api_keys").insert({
    org_id: orgId,
    name,
    prefix,
    key_hash: hash,
    can_write: input.canWrite === true,
    created_by: user.id,
  });
  if (error) return { error: error.message };
  revalidatePath(`/${orgSlug}/settings/integrations`);
  // The only time the key itself is available.
  return { error: null, key };
}

export async function deleteApiKey(id: string, orgSlug: string) {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.from("api_keys").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/${orgSlug}/settings/integrations`);
  return { error: null };
}
