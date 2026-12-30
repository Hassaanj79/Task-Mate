"use client";

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AccessModule, ModuleAccess, OrgRole, Team } from "@/lib/database.types";
import { ACCESS_LABEL, accessOf, ASSIGNABLE_ROLES, MODULES, ROLE_LABEL, ROLE_TEXT, type Who } from "@/lib/rbac";

const WHAT: Record<AccessModule, string> = {
  tasks: "Projects, goals, sprints, docs and forms",
  crm: "Contacts, companies, deals and reports",
  chat: "Channels and direct messages",
  support: "Customers' conversations and help articles",
  design: "Brand and designs",
  api: "Add API keys, and connect apps such as Claude",
};
const LEVELS = { none: "No access", view: "View", edit: "Edit" };
const API_LEVELS = { none: "Not allowed", view: "Read only", edit: "Read and write" };
const PLAIN = { member: { role: "member", access: {} }, guest: { role: "guest", access: {} } } satisfies Record<string, Who>;

type Levels = ReturnType<typeof accessOf>;
type Start = Who & { team_id?: string | null };
export type TeamChoice = Pick<Team, "id" | "name" | "access">;

/**
 * A role and team being chosen, with what they give in each module. What was set for one role is kept while looking at
 * another. `teams` is null where the database doesn't have them yet.
 */
export function useAccess(start: Start, teams: TeamChoice[] | null) {
  const [role, setRole] = useState<OrgRole>(start.role);
  const [teamId, setTeamId] = useState(teams?.some((t) => t.id === start.team_id) ? start.team_id! : null);
  const [sets, setSets] = useState<Record<"member" | "guest", Levels>>(() => {
    const own = accessOf(start);
    const limited = start.role === "member" || start.role === "guest";
    const other = (to: "member" | "guest") => {
      // In a team it's the team that says so, for every role.
      if (teamId) return accessOf({ role: to, access: start.access });
      const plain = accessOf(PLAIN[to]);
      if (!limited) return plain;
      // Parts they don't have stay closed when the role changes.
      for (const m of MODULES) if (own[m] === "none") plain[m] = "none";
      return plain;
    };
    return { member: start.role === "member" ? own : other("member"), guest: start.role === "guest" ? own : other("guest") };
  });
  const limited = role === "member" || role === "guest" ? role : null;
  const team = limited ? teams?.find((t) => t.id === teamId) : undefined;
  const ofTeam = team && accessOf({ role, access: team.access });
  const access = limited && sets[limited];
  const differs = ([...MODULES, "api"] as const).filter((m) => ofTeam && access && access[m] !== ofTeam[m]);
  return {
    role,
    setRole,
    teams,
    team,
    setTeam(id: string | null) {
      setTeamId(id);
      const chosen = teams?.find((t) => t.id === id);
      // Out of a team they keep what they had.
      if (chosen) setSets({ member: accessOf({ role: "member", access: chosen.access }), guest: accessOf({ role: "guest", access: chosen.access }) });
    },
    /** null for who can do everything. */
    access,
    /** The modules in which they don't have what their team has. */
    differs,
    setLevel: (module: AccessModule, level: Level) =>
      limited && setSets((now) => ({ ...now, [limited]: { ...now[limited], [module]: level } })),
    chosen: {
      role,
      access: access ?? {},
      ...(teams && {
        team_id: team?.id ?? null,
        own_access: Object.fromEntries(differs.map((m) => [m, access![m]])) as ModuleAccess,
      }),
    },
  };
}

type Level = "none" | "view" | "edit";
const NO_TEAM = "none";

/** The modules and the API, each with a level to choose. */
export function LevelFields({ role = "member", access, differs = [], onLevel }: {
  role?: OrgRole;
  access: Levels;
  /** Marked as not what the team has. */
  differs?: AccessModule[];
  onLevel: (module: AccessModule, level: Level) => void;
}) {
  const row = (m: AccessModule) => (
    // By role: the select sends an empty value when the choices in it change.
    <li key={`${role} ${m}`} className="flex items-center gap-3 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{ACCESS_LABEL[m]}</p>
        <p className="text-xs text-muted-foreground">{WHAT[m]}</p>
        {differs.includes(m) && <p className="text-xs font-medium text-primary">Different from the team</p>}
      </div>
      <Select value={access[m]} onValueChange={(v) => v && onLevel(m, v as Level)}>
        <SelectTrigger size="sm" aria-label={ACCESS_LABEL[m]} className="w-36 shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(m === "api" ? API_LEVELS : LEVELS)
            .filter(([level]) => level !== "edit" || role !== "guest")
            .map(([level, name]) => (
              <SelectItem key={level} value={level}>
                {name}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </li>
  );
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Modules</legend>
        <ul className="divide-y rounded-lg border">{MODULES.map(row)}</ul>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">API access</legend>
        <ul className="rounded-lg border">{row("api")}</ul>
        <p className="mt-1.5 text-xs text-muted-foreground">
          A key or app never reaches more than the person who added it. Taking this away stops theirs right away.
        </p>
      </fieldset>
    </>
  );
}

export function AccessFields({ value, isOwner = false }: { value: ReturnType<typeof useAccess>; isOwner?: boolean }) {
  const { role, setRole, teams, team, setTeam, access, differs, setLevel } = value;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="access-role">Role</Label>
        <Select value={role} onValueChange={(v) => setRole(v as OrgRole)}>
          <SelectTrigger id="access-role" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(isOwner ? (["owner", ...ASSIGNABLE_ROLES] as OrgRole[]) : ASSIGNABLE_ROLES).map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABEL[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{ROLE_TEXT[role]}</p>
      </div>
      {access && !!teams?.length && (
        <div className="space-y-2">
          <Label htmlFor="access-team">Team</Label>
          <Select value={team?.id ?? NO_TEAM} onValueChange={(v) => v && setTeam(v === NO_TEAM ? null : v)}>
            <SelectTrigger id="access-team" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TEAM}>No team</SelectItem>
              {teams.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {team && (
            <p className="text-xs text-muted-foreground">
              They get what the team has, also when that changes later. What you set differently below stays theirs.
            </p>
          )}
        </div>
      )}
      {access && <LevelFields role={role} access={access} differs={differs} onLevel={setLevel} />}
    </div>
  );
}

/** Someone's access in one line, such as "CRM, Chat (view)". */
export function accessText(who: Who): string {
  if (who.role === "owner" || who.role === "admin") return "Everything";
  const levels = accessOf(who);
  const parts = MODULES.filter((m) => levels[m] !== "none").map(
    (m) => ACCESS_LABEL[m] + (levels[m] === "view" && who.role === "member" ? " (view)" : ""),
  );
  if (levels.api !== "none") parts.push(levels.api === "view" ? "API (read)" : "API");
  return parts.join(", ") || "No modules";
}
