import "server-only";
import { requireModule } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { canEdit, roleIn } from "@/lib/rbac";
import type { OrgRole, Profile, Project } from "@/lib/database.types";

export type DirectoryProject = Pick<Project, "id" | "name" | "color" | "icon" | "archived">;
export type OrgDirectory = {
  orgId: string;
  orgSlug: string;
  /** Within tasks. */
  role: OrgRole;
  projects: DirectoryProject[];
  members: Profile[];
  /** Members who can be given work: everyone who can change tasks. */
  workerIds: string[];
};

/** For the workspace-wide pages of tasks. */
export async function loadOrgDirectory(orgSlug: string): Promise<OrgDirectory> {
  const org = await requireModule(orgSlug, "tasks");
  const supabase = await createClient();
  const [{ data: projects }, { data: rows }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, color, icon, archived")
      .eq("org_id", org.id)
      .order("name"),
    supabase.from("organization_members").select("*, profiles(*)").eq("org_id", org.id),
  ]);
  const members = (rows ?? []).flatMap((r) => {
    const profile = r.profiles as unknown as Profile | null;
    return profile ? [{ profile, works: canEdit(r, "tasks") }] : [];
  });
  return {
    orgId: org.id,
    orgSlug,
    role: roleIn(org, "tasks"),
    projects: projects ?? [],
    members: members.map((m) => m.profile),
    workerIds: members.filter((m) => m.works).map((m) => m.profile.id),
  };
}
