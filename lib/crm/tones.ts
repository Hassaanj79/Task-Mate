import type { StageKind } from "@/lib/crm/types";

// The colours of the app. An element with data-tone="blue" gives the tone-…
// classes in globals.css inside it their colour.

export type Tone = "blue" | "violet" | "pink" | "orange" | "amber" | "teal" | "green" | "slate" | "red";

/** Each part of the CRM has one colour, in the menu and on its cards. */
export const AREA_TONE: Record<string, Tone> = {
  "": "orange",
  leads: "blue",
  contacts: "violet",
  companies: "orange",
  deals: "green",
  activities: "amber",
  tasks: "blue",
  dashboards: "pink",
  reports: "teal",
  performance: "amber",
  changes: "slate",
};

/** The same for the screens of Tasks. What the CRM has too, such as reports, looks the same in both. */
export const TASKS_TONE: Record<string, Tone> = {
  "": "orange",
  "my-tasks": "blue",
  inbox: "pink",
  goals: "green",
  sprints: "violet",
  workload: "amber",
  reports: "teal",
  projects: "orange",
  docs: "blue",
  forms: "violet",
  archive: "slate",
};

export const SUPPORT_TONE: Record<string, Tone> = {
  "": "violet",
  mine: "blue",
  unassigned: "amber",
  snoozed: "pink",
  closed: "green",
  articles: "orange",
  replies: "blue",
  reports: "teal",
};

export const DESIGN_TONE: Record<string, Tone> = {
  brand: "orange",
};

export const SETTINGS_TONE: Record<string, Tone> = {
  profile: "violet",
  notifications: "pink",
  general: "slate",
  members: "blue",
  integrations: "teal",
  crm: "green",
  "crm/fields": "blue",
  "crm/home": "orange",
  "crm/products": "teal",
  "crm/routing": "amber",
  "crm/workflows": "pink",
  labels: "orange",
  fields: "blue",
  automations: "amber",
  import: "green",
  chat: "teal",
  support: "violet",
};

/** The colour of a screen, from its address. The shell gives it to everything on the page. */
export function screenTone(path: string): Tone {
  const [, , area = "", id = "", sub = ""] = path.split("/");
  if (area === "crm") return AREA_TONE[id] ?? "orange";
  if (area === "chat") return "teal";
  if (area === "support") return SUPPORT_TONE[id] ?? "violet";
  if (area === "design") return DESIGN_TONE[id] ?? "pink";
  if (area === "settings") return SETTINGS_TONE[`${id}/${sub}`] ?? SETTINGS_TONE[id] ?? "slate";
  return TASKS_TONE[area] ?? "orange";
}

const PEOPLE: Tone[] = ["blue", "violet", "teal", "amber", "pink", "green", "orange"];

/** Someone's initials have the same colour everywhere. */
export function personTone(id: string | null | undefined): Tone {
  if (!id) return "slate";
  return PEOPLE[(parseInt(id.slice(0, 6), 16) || 0) % PEOPLE.length];
}

export const ACTIVITY_TONE = { note: "amber", call: "green", email: "blue", meeting: "violet", task: "pink" } as const;

const OPEN: Tone[] = ["blue", "violet", "pink", "orange", "amber", "teal"];

/** A stage keeps its colour wherever it's shown: by its place in its pipeline. */
export function stageTone(stage: { id: string; kind: StageKind }, stages: { id: string; kind: StageKind }[]): Tone {
  if (stage.kind === "won") return "green";
  if (stage.kind === "lost") return "slate";
  const at = stages.filter((s) => s.kind === "open").findIndex((s) => s.id === stage.id);
  return OPEN[Math.max(0, at) % OPEN.length];
}
