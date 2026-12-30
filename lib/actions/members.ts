"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { canManageMembers, readLevels, ROLE_LABEL, toAccess } from "@/lib/rbac";
import { displayName } from "@/lib/format";
import { siteUrl } from "@/lib/site-url";
import { sendEmail, type SendResult } from "@/lib/email/send";
import { workspaceInviteEmail } from "@/lib/email/templates";
import type { ModuleAccess, OrgRole } from "@/lib/database.types";

const ASSIGNABLE: OrgRole[] = ["admin", "member", "guest"];

const INVITE_DAYS = 14;

/** `team_id` is left out where the database has no teams yet. */
type Given = { role: OrgRole; access: ModuleAccess; team_id?: string | null; own_access?: ModuleAccess };

/** In a team, the database works out the access: the team's, with their own exceptions. */
function columns({ role, access, team_id, own_access }: Given) {
  if (team_id && !canManageMembers(role)) return { role, team_id, own_access: readLevels(own_access) };
  return { role, access: toAccess(role, access), ...(team_id !== undefined && { team_id: null, own_access: {} }) };
}

// Also used to send an invitation again: same link, new expiry.
export async function inviteMember(
  orgId: string,
  orgSlug: string,
  input: Given & { email: string },
): Promise<{ error: string | null; email?: SendResult; token?: string }> {
  const user = await requireUser();
  const email = String(input.email ?? "").trim().toLowerCase();
  const { role } = input;
  if (!email) return { error: "Email is required." };
  if (!ASSIGNABLE.includes(role)) return { error: "Invalid role." };

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("organization_members")
    .select("id, profiles!inner(email)")
    .eq("org_id", orgId)
    .eq("profiles.email", email)
    .limit(1);
  if (existing?.length) return { error: "That person is already a member." };

  // upsert-style: replace any prior invite for this email in this org.
  const { data: invite, error } = await supabase
    .from("invitations")
    .upsert(
      {
        org_id: orgId,
        email,
        ...columns(input),
        status: "pending",
        invited_by: user.id,
        expires_at: new Date(Date.now() + INVITE_DAYS * 864e5).toISOString(),
      },
      { onConflict: "org_id,email" },
    )
    .select("token")
    .single();
  if (error) return { error: error.message };

  const [{ data: org }, { data: inviter }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).single(),
    supabase.from("profiles").select("*").eq("id", user.id).single(),
  ]);
  const sent = await sendEmail({
    to: email,
    ...workspaceInviteEmail({
      inviter: displayName(inviter),
      workspace: org?.name ?? "the workspace",
      role: ROLE_LABEL[role],
      url: `${await siteUrl()}/invite/${invite.token}`,
      days: INVITE_DAYS,
    }),
  });

  revalidatePath(`/${orgSlug}/settings/members`);
  return { error: null, email: sent, token: invite.token };
}

export async function revokeInvite(inviteId: string, orgSlug: string) {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.from("invitations").delete().eq("id", inviteId);
  if (error) return { error: error.message };
  revalidatePath(`/${orgSlug}/settings/members`);
  return { error: null };
}

const ALL_ROLES: OrgRole[] = ["owner", "admin", "member", "guest"];

/** Someone's role and what they have in each module. The database checks who may change whom. */
export async function changeMemberAccess(
  memberId: string,
  orgSlug: string,
  given: Given,
) {
  await requireUser();
  if (!ALL_ROLES.includes(given.role)) return { error: "Invalid role." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organization_members")
    .update(columns(given))
    .eq("id", memberId)
    .select("id");
  if (error) return { error: error.message };
  if (data.length === 0) return { error: "You can't change this person's access." };
  revalidatePath(`/${orgSlug}`, "layout");
  return { error: null };
}

/** Adds a team, or changes one: that changes what everyone in it has. */
export async function saveTeam(orgId: string, orgSlug: string, id: string | null, input: { name: string; access: ModuleAccess }) {
  await requireUser();
  const name = String(input.name ?? "").trim();
  if (!name || name.length > 60) return { error: "Give the team a name, up to 60 characters." };
  const team = { name, access: toAccess("member", input.access) };
  const teams = (await createClient()).from("teams");
  const { data, error } = await (id
    ? teams.update(team).eq("id", id).eq("org_id", orgId).select("id")
    : teams.insert({ org_id: orgId, ...team }).select("id"));
  if (error?.code === "23505") return { error: "There is already a team with this name." };
  if (error) return { error: error.message };
  if (data.length === 0) return { error: "This team isn't there anymore." };
  revalidatePath(`/${orgSlug}`, "layout");
  return { error: null };
}

/** Whoever is in it keeps what they have. */
export async function deleteTeam(id: string, orgSlug: string) {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.from("teams").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/${orgSlug}/settings/members`);
  return { error: null };
}

export async function removeMember(memberId: string, orgSlug: string) {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organization_members")
    .delete()
    .eq("id", memberId)
    .select("id");
  if (error) return { error: error.message };
  if (data.length === 0) return { error: "You can't remove this person." };
  revalidatePath(`/${orgSlug}/settings/members`);
  return { error: null };
}

// Called from /invite/[token]: joins the signed-in user to the org via the
// SECURITY DEFINER RPC, which checks the token + email match server-side.
export async function acceptInvitation(token: string) {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invitation", {
    p_token: token,
  });
  if (error) return { error: error.message };

  const { data: org } = await supabase
    .from("organizations")
    .select("slug")
    .eq("id", data as string)
    .single();

  revalidatePath("/", "layout");
  if (org?.slug) redirect(`/${org.slug}`);
  redirect("/");
}
