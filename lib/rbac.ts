import type { AccessModule, ModuleAccess, OrgRole } from "@/lib/database.types";

// Client/server-shared role helpers. These mirror the RLS policies for UX
// (hiding buttons users can't use). The database RLS is the real enforcement.

export const ROLE_RANK: Record<OrgRole, number> = {
  owner: 3,
  admin: 2,
  member: 1,
  guest: 0,
};

export function canWrite(role: OrgRole): boolean {
  // owner / admin / member can create & edit; viewers are read-only. For one module: roleIn.
  return ROLE_RANK[role] >= ROLE_RANK.member;
}

export function canManageMembers(role: OrgRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK.admin;
}

export function canConfigureOrg(role: OrgRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK.admin;
}

export function canDeleteOrg(role: OrgRole): boolean {
  return role === "owner";
}

export const ROLE_LABEL: Record<OrgRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  // The name this role had before; the database still uses it.
  guest: "Viewer",
};

export const ASSIGNABLE_ROLES: OrgRole[] = ["admin", "member", "guest"];

export const ROLE_TEXT: Record<OrgRole, string> = {
  owner: "Everything, and can delete the workspace.",
  admin: "Everything, including people and settings.",
  member: "Can work in the modules you choose.",
  guest: "Can look at the modules you choose, but not change anything.",
};

// -- Access per module --------------------------------------------------------

/** The parts of the app someone can have. Goals, sprints, docs and forms are part of tasks. */
export const MODULES = ["tasks", "crm", "chat", "support", "design"] as const;
export const ACCESS_LABEL: Record<AccessModule, string> = {
  tasks: "Tasks",
  crm: "CRM",
  chat: "Chat",
  support: "Support",
  design: "Design",
  api: "API and connected apps",
};

/** 0 nothing, 1 view, 2 edit. For the API: 1 adds keys and apps that read, 2 also those that write. */
export type Level = 0 | 1 | 2;
export type Who = { role: OrgRole; access?: ModuleAccess | null };

/** Keep in step with access_level() in migration 0075. */
export function levelOf({ role, access }: Who, module: AccessModule): Level {
  if (canManageMembers(role)) return 2;
  const given = access?.[module] ?? (module === "api" ? "none" : "edit");
  const level = given === "edit" ? 2 : given === "view" ? 1 : 0;
  return role === "guest" && level === 2 ? 1 : level;
}

export const canSee = (who: Who, module: AccessModule) => levelOf(who, module) > 0;
export const canEdit = (who: Who, module: AccessModule) => levelOf(who, module) === 2;

/** Someone's role within one module: who may only view it is a viewer there. */
export const roleIn = (who: Who, module: AccessModule): OrgRole => (canEdit(who, module) ? who.role : "guest");

/** Every level in words. */
export function accessOf(who: Who): Record<AccessModule, "none" | "view" | "edit"> {
  const word = (m: AccessModule) => (["none", "view", "edit"] as const)[levelOf(who, m)];
  return { tasks: word("tasks"), crm: word("crm"), chat: word("chat"), support: word("support"), design: word("design"), api: word("api") };
}

const LEVELS = ["none", "view", "edit"] as const;

/** The levels in what was sent, leaving out anything else. */
export function readLevels(asked: unknown): ModuleAccess {
  const given: ModuleAccess = {};
  if (asked && typeof asked === "object")
    for (const m of [...MODULES, "api"] as const) {
      const level = LEVELS.find((l) => l === (asked as Record<string, unknown>)[m]);
      if (level) given[m] = level;
    }
  return given;
}

/** What was asked for, checked and complete, to be saved with a role. Owners and admins have everything, so nothing is kept for them. */
export const toAccess = (role: OrgRole, asked: unknown): ModuleAccess =>
  canManageMembers(role) ? {} : accessOf({ role, access: readLevels(asked) });
