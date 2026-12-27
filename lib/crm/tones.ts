import type { StageKind } from "@/lib/crm/types";

// The colours of the CRM. An element with data-tone="blue" gives the tone-…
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

export const ACTIVITY_TONE = { note: "amber", call: "green", email: "blue", meeting: "violet", task: "pink" } as const;

const OPEN: Tone[] = ["blue", "violet", "pink", "orange", "amber", "teal"];

/** A stage keeps its colour wherever it's shown: by its place in its pipeline. */
export function stageTone(stage: { id: string; kind: StageKind }, stages: { id: string; kind: StageKind }[]): Tone {
  if (stage.kind === "won") return "green";
  if (stage.kind === "lost") return "slate";
  const at = stages.filter((s) => s.kind === "open").findIndex((s) => s.id === stage.id);
  return OPEN[Math.max(0, at) % OPEN.length];
}
