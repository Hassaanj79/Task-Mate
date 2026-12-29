"use server";

import { redirect } from "next/navigation";
import { newCode, backTo, readAuthorize } from "@/lib/api/oauth";
import { requireUser } from "@/lib/auth";
import { siteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

export type AllowState = { error: string } | null;

// The buttons on /oauth/authorize.
export async function answerApp(_prev: AllowState, form: FormData): Promise<AllowState> {
  await requireUser();
  const origin = await siteUrl();
  const request = readAuthorize(new URLSearchParams(String(form.get("request") ?? "")), origin);
  if (typeof request === "string") return { error: request };

  const supabase = await createClient();
  const { data: name } = await supabase.rpc("oauth_client_name", {
    p_client: request.client_id,
    p_redirect: request.redirect_uri,
  });
  // Never send anyone to an address the app didn't register.
  if (!name) return { error: "This app isn't known here. Start again from the app." };
  if (form.get("answer") !== "allow") redirect(backTo(request, origin, { error: "access_denied" }));

  const orgs = [...new Set(form.getAll("org").map(String))];
  if (orgs.length === 0) return { error: "Choose at least one workspace." };
  const writes = request.readOnly ? [] : orgs.filter((id) => form.get(`access-${id}`) === "write");
  const { code, hash } = newCode();
  const asked = {
    p_client: request.client_id,
    p_redirect: request.redirect_uri,
    p_challenge: request.code_challenge,
    p_code_hash: hash,
  };
  const { error } =
    orgs.length === 1
      ? await supabase.rpc("oauth_allow", { ...asked, p_org: orgs[0], p_write: writes.length === 1 })
      : await supabase.rpc("oauth_allow_many", { ...asked, p_orgs: orgs, p_write_orgs: writes });
  // Several at once came with migration 0074.
  if (error?.code === "PGRST202") return { error: "Only one workspace can be connected until the database is updated." };
  if (error) {
    if (error.code !== "42501") console.error("oauth:", error.message);
    return { error: error.code === "42501" ? "You can't connect an app to one of these workspaces." : "Something went wrong. Try again." };
  }
  redirect(backTo(request, origin, { code }));
}

/** Someone else should answer: back here after they log in. */
export async function switchAccount(form: FormData) {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect(`/login?redirect=${encodeURIComponent(`/oauth/authorize?${String(form.get("request") ?? "")}`)}`);
}
