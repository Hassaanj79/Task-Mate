"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/rbac";
import { displayName } from "@/lib/format";
import { siteUrl } from "@/lib/site-url";
import { sendEmail, type SendResult } from "@/lib/email/send";
import { workspaceInviteEmail } from "@/lib/email/templates";
import type { OrgRole } from "@/lib/database.types";

const ASSIGNABLE: OrgRole[] = ["admin", "member", "guest"];

const INVITE_DAYS = 14;

// Also used to send an invitation again: same link, new expiry.
export async function inviteMember(
  orgId: string,
  orgSlug: string,
  formData: FormData,
): Promise<{ error: string | null; email?: SendResult; token?: string }> {
  const user = await requireUser();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = String(formData.get("role") ?? "member") as OrgRole;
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
        role,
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

export async function changeMemberRole(
  memberId: string,
  orgSlug: string,
  role: OrgRole,
) {
  const user = await requireUser();
  if (!ALL_ROLES.includes(role)) return { error: "Invalid role." };
  const supabase = await createClient();

  // Look up the target row so we can reason about org + current role.
  const { data: target } = await supabase
    .from("organization_members")
    .select("org_id, role, user_id")
    .eq("id", memberId)
    .maybeSingle();
  if (!target) return { error: "Member not found." };

  // The caller's own role in that org decides what they may grant.
  const { data: me } = await supabase
    .from("organization_members")
    .select("role")
    .eq("org_id", target.org_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!me) return { error: "Not a member of this workspace." };

  // Only an owner may grant or revoke the owner role.
  if ((role === "owner" || target.role === "owner") && me.role !== "owner")
    return { error: "Only an owner can change the owner role." };

  const { error } = await supabase
    .from("organization_members")
    .update({ role })
    .eq("id", memberId);
  if (error) return { error: error.message };
  revalidatePath(`/${orgSlug}/settings/members`);
  return { error: null };
}

export async function removeMember(memberId: string, orgSlug: string) {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from("organization_members")
    .delete()
    .eq("id", memberId);
  if (error) return { error: error.message };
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
