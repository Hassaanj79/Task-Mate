import "server-only";
import { notFound } from "next/navigation";
import { getActiveOrg } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { canWrite } from "@/lib/rbac";
import type { OrgRole, Profile, Project } from "@/lib/database.types";

export type DirectoryProject = Pick<Project, "id" | "name" | "color" | "icon" | "archived">;
export type OrgDirectory = {
  orgId: string;
  orgSlug: string;
  role: OrgRole;
  projects: DirectoryProject[];
  members: Profile[];
  /** Members who can be given work: everyone but guests. */
  workerIds: string[];
};

/** For the workspace-wide pages, which guests don't get. */
export async function loadOrgDirectory(orgSlug: string): Promise<OrgDirectory> {
  const org = await getActiveOrg(orgSlug);
  if (!canWrite(org.role)) notFound();
  const supabase = await createClient();
  const [{ data: projects }, { data: rows }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, color, icon, archived")
      .eq("org_id", org.id)
      .order("name"),
    supabase.from("organization_members").select("role, profiles(*)").eq("org_id", org.id),
  ]);
  const members = (rows ?? []).flatMap((r) => {
    const profile = r.profiles as unknown as Profile | null;
    return profile ? [{ profile, role: r.role as OrgRole }] : [];
  });
  return {
    orgId: org.id,
    orgSlug,
    role: org.role,
    projects: projects ?? [],
    members: members.map((m) => m.profile),
    workerIds: members.filter((m) => canWrite(m.role)).map((m) => m.profile.id),
  };
}
