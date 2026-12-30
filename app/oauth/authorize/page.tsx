import type { Metadata } from "next";
import { AuthCard, Notice } from "@/components/auth/auth-ui";
import { readAuthorize } from "@/lib/api/oauth";
import { getUserOrgs, requireUser } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { canEdit, canSee } from "@/lib/rbac";
import { siteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";
import { AllowForm } from "./allow-form";

export const metadata: Metadata = { title: "Connect an app", referrer: "no-referrer", robots: { index: false } };

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

// Where an assistant such as Claude sends someone to allow it in.
export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [user, search] = await Promise.all([requireUser(), searchParams]);
  const query = new URLSearchParams(
    Object.entries(search).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])),
  );
  const request = readAuthorize(query, await siteUrl());
  const stop = (text: string) => (
    <AuthCard title="This app can't be connected" description="Go back to the app and try again.">
      <Notice tone="error">{text}</Notice>
    </AuthCard>
  );
  if (typeof request === "string") return stop(request);

  const supabase = await createClient();
  const [{ data: name, error }, orgs, { data: before }] = await Promise.all([
    supabase.rpc("oauth_client_name", { p_client: request.client_id, p_redirect: request.redirect_uri }),
    getUserOrgs(),
    supabase.from("api_keys").select("org_id, can_write").eq("client_id", request.client_id).eq("created_by", user.id),
  ]);
  if (error?.code === "PGRST202") return stop("Signing in from other apps isn't set up yet.");
  if (!name) return stop("This app isn't known here, or it asked to send you to an address that isn't its own.");
  const mine = orgs.filter((o) => canSee(o, "api"));
  if (mine.length === 0) return stop("You don't have API access in any workspace yet. Ask a workspace admin to give it to you, under Settings, Members.");

  const { hostname } = new URL(request.redirect_uri);
  return (
    <AuthCard title={`Connect ${name}?`} description={`It wants to use ${APP_NAME} for you.`}>
      <AllowForm
        request={query.toString()}
        app={name}
        goesTo={LOCAL.test(hostname) ? "an app on this computer" : hostname}
        email={user.email ?? ""}
        orgs={mine.map((o) => ({ id: o.id, name: o.name, canWrite: canEdit(o, "api") }))}
        before={Object.fromEntries((before ?? []).map((k) => [k.org_id, k.can_write ? "write" : "read"]))}
        readOnly={request.readOnly}
      />
    </AuthCard>
  );
}
