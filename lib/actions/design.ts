"use server";

import { getUser } from "@/lib/auth";
import { handoffPath } from "@/lib/design/handoff";
import { createClient } from "@/lib/supabase/server";

/** Makes a link to the package of a design, for whoever can see the design. */
export async function handoffLink(design: string, version: number): Promise<{ error: string } | { error: null; path: string }> {
  const user = await getUser();
  if (!user) return { error: "Sign in again." };
  if (!process.env.SUPABASE_JWT_SECRET) return { error: "Links aren't set up: SUPABASE_JWT_SECRET is missing on the server." };
  const { data } = await (await createClient()).from("designs").select("version").eq("id", design).maybeSingle();
  if (!data || !Number.isInteger(version) || version < 0 || version > data.version) return { error: "This design isn't here any more." };
  return { error: null, path: handoffPath(design, version, user.id) };
}
