import { addDays, dayKey, isOverdue } from "@/lib/dates";
import { PRIORITIES, PRIORITY_RANK } from "@/lib/constants";
import { displayName } from "@/lib/format";
import { sprintState } from "@/lib/sprints";
import { chosenOptions, fieldSortKey, hasOptions } from "@/lib/fields";
import type {
  CustomField,
  FieldValue,
  Label,
  Profile,
  Sprint,
  TaskExtras,
  TaskPriority,
  TaskStatus,
} from "@/lib/database.types";
import type { TaskWithLabels } from "@/lib/task-query";

// What a project view shows: filters, grouping and sorting. It lives in the
// URL, so every view can be linked, and is stored as-is in saved_views.config.

export const LAYOUTS = ["board", "list", "calendar", "timeline"] as const;
export type Layout = (typeof LAYOUTS)[number];

export const GROUPS = ["status", "assignee", "priority", "label", "due", "sprint", "none"] as const;
/** A custom field, by id. */
export type FieldKey = `cf:${string}`;
const FIELD_KEY = /^cf:[0-9a-f-]{36}$/;
const fieldKey = (v: string | null): FieldKey | null =>
  v && FIELD_KEY.test(v) ? (v as FieldKey) : null;
export const fieldOf = (fields: CustomField[], key: string) =>
  key.startsWith("cf:") ? fields.find((f) => f.id === key.slice(3)) : undefined;
/** Fields with a fixed set of values can be filtered and grouped by. */
export const isFacet = (f: CustomField) => hasOptions(f.type) || f.type === "checkbox";

export type GroupBy = (typeof GROUPS)[number] | FieldKey;
export const GROUP_LABEL: Record<(typeof GROUPS)[number], string> = {
  status: "Status",
  assignee: "Assignee",
  priority: "Priority",
  label: "Type",
  due: "Due date",
  sprint: "Sprint",
  none: "None",
};

export const SORTS = ["title", "status", "priority", "assignee", "start", "due"] as const;
export type SortField = (typeof SORTS)[number] | FieldKey;

export const DUE_FILTERS = ["overdue", "today", "week", "none"] as const;
export type DueFilter = (typeof DUE_FILTERS)[number];
export const DUE_LABEL: Record<DueFilter, string> = {
  overdue: "Overdue",
  today: "Due today",
  week: "Due in the next 7 days",
  none: "No due date",
};

/** Assignee filter values besides user ids. */
export const ME = "me";
export const NOBODY = "none";
/** Sprint filter values besides sprint ids. */
export const CURRENT_SPRINT = "current";
export const NO_SPRINT = "none";

export type ViewConfig = {
  search: string;
  statuses: string[];
  assignees: string[];
  priorities: TaskPriority[];
  labels: string[];
  sprints: string[];
  due: DueFilter | null;
  hideDone: boolean;
  /** Only tasks waiting for another task. */
  waiting: boolean;
  /** Field id → accepted option ids ("yes"/"no" for a checkbox). */
  fields: Record<string, string[]>;
  group: GroupBy;
  sort: { field: SortField; desc: boolean } | null;
};

export const DEFAULT_VIEW: ViewConfig = {
  search: "",
  statuses: [],
  assignees: [],
  priorities: [],
  labels: [],
  sprints: [],
  due: null,
  hideDone: false,
  waiting: false,
  fields: {},
  group: "status",
  sort: null,
};

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
  list.includes(v as T) ? (v as T) : null;

/** URL parameters owned by the view config. */
const KEYS = [
  "q", "status", "assignee", "priority", "type", "sprint", "due", "done", "waiting", "fields", "group", "sort",
];

/** "<field id>:<option>.<option>,<field id>:<option>" */
function parseFieldFilters(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of text.split(",")) {
    const m = part.match(/^([0-9a-f-]{36}):([a-z0-9.]+)$/);
    const values = m ? [...new Set(m[2].split(".").filter(Boolean))] : [];
    if (m && values.length > 0) out[m[1]] = values;
  }
  return out;
}
const writeFieldFilters = (f: Record<string, string[]>) =>
  Object.keys(f)
    .filter((id) => f[id].length > 0)
    .sort()
    .map((id) => `${id}:${[...f[id]].sort().join(".")}`)
    .join(",");

export function parseView(params: { get(key: string): string | null }): ViewConfig {
  const list = (k: string) => [
    ...new Set((params.get(k) ?? "").split(",").filter(Boolean)),
  ];
  const sort = params.get("sort") ?? "";
  const by = sort.replace(/^-/, "");
  const field = oneOf(SORTS, by) ?? fieldKey(by);
  return {
    search: params.get("q") ?? "",
    statuses: list("status"),
    assignees: list("assignee"),
    priorities: list("priority").filter((p): p is TaskPriority => p in PRIORITY_RANK),
    labels: list("type"),
    sprints: list("sprint"),
    due: oneOf(DUE_FILTERS, params.get("due")),
    hideDone: params.get("done") === "hide",
    waiting: params.get("waiting") === "1",
    fields: parseFieldFilters(params.get("fields") ?? ""),
    group:
      oneOf(GROUPS, params.get("group")) ?? fieldKey(params.get("group")) ?? DEFAULT_VIEW.group,
    sort: field ? { field, desc: sort.startsWith("-") } : null,
  };
}

/** Write a config into URL parameters, leaving unrelated ones alone. */
export function writeView(params: URLSearchParams, view: ViewConfig): URLSearchParams {
  for (const k of KEYS) params.delete(k);
  const set = (k: string, v: string) => v && params.set(k, v);
  set("q", view.search);
  set("status", view.statuses.join(","));
  set("assignee", view.assignees.join(","));
  set("priority", view.priorities.join(","));
  set("type", view.labels.join(","));
  set("sprint", view.sprints.join(","));
  set("due", view.due ?? "");
  set("done", view.hideDone ? "hide" : "");
  set("waiting", view.waiting ? "1" : "");
  set("fields", writeFieldFilters(view.fields));
  set("group", view.group === DEFAULT_VIEW.group ? "" : view.group);
  set("sort", view.sort ? (view.sort.desc ? "-" : "") + view.sort.field : "");
  return params;
}

/** Stored form: the same string parameters the URL uses. */
export function viewToRecord(view: ViewConfig): Record<string, string> {
  return Object.fromEntries(writeView(new URLSearchParams(), view));
}

/** Read a stored config. Anything unknown or malformed is dropped. */
export function viewFromRecord(value: unknown): ViewConfig {
  const rec = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return parseView({
    get: (k) => (Object.hasOwn(rec, k) && typeof rec[k] === "string" ? rec[k] : null),
  });
}

export function sameView(a: ViewConfig, b: ViewConfig): boolean {
  const norm = (v: ViewConfig) =>
    JSON.stringify(
      viewToRecord({
        ...v,
        statuses: [...v.statuses].sort(),
        assignees: [...v.assignees].sort(),
        priorities: [...v.priorities].sort(),
        labels: [...v.labels].sort(),
        sprints: [...v.sprints].sort(),
      }),
    );
  return norm(a) === norm(b);
}

/** Filters other than the search text. */
export function filterCount(v: ViewConfig): number {
  return (
    v.statuses.length +
    v.assignees.length +
    v.priorities.length +
    v.labels.length +
    v.sprints.length +
    (v.due ? 1 : 0) +
    (v.hideDone ? 1 : 0) +
    (v.waiting ? 1 : 0) +
    Object.values(v.fields).reduce((n, list) => n + list.length, 0)
  );
}

export function clearFilters(v: ViewConfig): ViewConfig {
  return { ...DEFAULT_VIEW, group: v.group, sort: v.sort };
}

export type ViewContext = {
  statuses: TaskStatus[];
  members: Profile[];
  labels: Label[];
  doneIds: Set<string>;
  currentUserId: string;
  today: string;
  /** Empty while loading, and until migration 0024 is applied. */
  fields: CustomField[];
  extras: ReadonlyMap<string, TaskExtras>;
  /** Empty until migration 0027 is applied. */
  sprints: Sprint[];
};

function matchesField(f: CustomField, value: FieldValue | undefined, wanted: string[]): boolean {
  if (f.type === "checkbox") return wanted.includes(value === true ? "yes" : "no");
  return chosenOptions(f, value).some((o) => wanted.includes(o.id));
}

export function filterTasks(
  tasks: TaskWithLabels[],
  v: ViewConfig,
  ctx: Pick<ViewContext, "doneIds" | "currentUserId" | "today" | "fields" | "extras" | "sprints">,
): TaskWithLabels[] {
  const search = v.search.trim().toLowerCase();
  const people = new Set(v.assignees.map((a) => (a === ME ? ctx.currentUserId : a)));
  const weekEnd = addDays(ctx.today, 7);
  const sprints = new Set(
    v.sprints.flatMap((s) =>
      s === CURRENT_SPRINT
        ? ctx.sprints.filter((x) => sprintState(x, ctx.today) === "current").map((x) => x.id)
        : [s],
    ),
  );
  // A field deleted since the view was saved filters nothing.
  const byField = ctx.fields.filter((f) => isFacet(f) && v.fields[f.id]?.length);
  return tasks.filter((t) => {
    const done = t.status_id !== null && ctx.doneIds.has(t.status_id);
    if (search && !t.title.toLowerCase().includes(search)) return false;
    if (v.hideDone && done) return false;
    const extras = ctx.extras.get(t.id);
    if (v.waiting && (done || !extras?.waiting_on)) return false;
    if (!byField.every((f) => matchesField(f, extras?.fields[f.id], v.fields[f.id]))) return false;
    if (v.statuses.length && !v.statuses.includes(t.status_id ?? "")) return false;
    if (v.priorities.length && !v.priorities.includes(t.priority)) return false;
    if (v.labels.length && !t.label_ids.some((l) => v.labels.includes(l))) return false;
    if (v.sprints.length && !sprints.has(t.sprint_id ?? NO_SPRINT)) return false;
    if (
      people.size &&
      !(people.has(NOBODY) && t.assignee_ids.length === 0) &&
      !t.assignee_ids.some((a) => people.has(a))
    )
      return false;
    if (v.due) {
      const due = t.due_date ? dayKey(t.due_date) : null;
      if (v.due === "none") return due === null;
      if (due === null) return false;
      if (v.due === "overdue") return !done && isOverdue(due, ctx.today);
      if (v.due === "today") return due === ctx.today;
      return due >= ctx.today && due <= weekEnd;
    }
    return true;
  });
}

export function sortTasks(
  tasks: TaskWithLabels[],
  sort: ViewConfig["sort"],
  ctx: Pick<ViewContext, "statuses" | "members" | "fields" | "extras">,
): TaskWithLabels[] {
  const manual = (a: TaskWithLabels, b: TaskWithLabels) =>
    a.position - b.position || a.id.localeCompare(b.id);
  if (!sort) return [...tasks].sort(manual);

  const statusPos = new Map(ctx.statuses.map((s) => [s.id, s.position]));
  const names = new Map(ctx.members.map((m) => [m.id, displayName(m).toLowerCase()]));
  const custom = fieldOf(ctx.fields, sort.field);
  // null = nothing to sort by; those go last in either direction.
  const key = (t: TaskWithLabels): string | number | null => {
    switch (sort.field) {
      case "title":
        return t.title.toLowerCase();
      case "status":
        return statusPos.get(t.status_id ?? "") ?? null;
      case "priority":
        return PRIORITY_RANK[t.priority] || null;
      case "assignee":
        return names.get(t.assignee_ids[0]) ?? null;
      case "start":
        return t.start_date && dayKey(t.start_date);
      case "due":
        return t.due_date && dayKey(t.due_date);
      default:
        return custom ? fieldSortKey(custom, ctx.extras.get(t.id)?.fields[custom.id]) : null;
    }
  };
  const dir = sort.desc ? -1 : 1;
  return tasks
    .map((t) => ({ t, k: key(t) }))
    .sort((a, b) => {
      if (a.k === null || b.k === null)
        return Number(a.k === null) - Number(b.k === null) || manual(a.t, b.t);
      const c =
        typeof a.k === "string" ? a.k.localeCompare(String(b.k)) : a.k - Number(b.k);
      return c * dir || manual(a.t, b.t);
    })
    .map((x) => x.t);
}

/** What a task created inside a group starts with. */
export type NewTaskPreset = {
  status_id?: string;
  priority?: TaskPriority;
  assignee_id?: string;
  label_id?: string;
  start_date?: string;
  due_date?: string;
  sprint_id?: string;
  field?: { id: string; value: string | boolean };
};

export type TaskGroup = {
  key: string;
  name: string;
  color: string | null;
  tasks: TaskWithLabels[];
  /** null when adding here makes no sense (e.g. "Overdue"). */
  preset: NewTaskPreset | null;
};

/**
 * Split tasks into groups, keeping their order. Grouping by assignee or type
 * lists a task under each one it has.
 */
export function groupTasks(
  tasks: TaskWithLabels[],
  group: GroupBy,
  ctx: ViewContext,
): TaskGroup[] {
  const make = (
    key: string,
    name: string,
    color: string | null,
    preset: NewTaskPreset | null,
  ): TaskGroup => ({ key, name, color, preset, tasks: [] });
  let groups: TaskGroup[];
  let keysOf: (t: TaskWithLabels) => string[];
  // Groups that show even when empty, so there's somewhere to add a task.
  let keepEmpty = false;

  switch (group) {
    case "status": {
      groups = [...ctx.statuses]
        .sort((a, b) => a.position - b.position)
        .map((s) => make(s.id, s.name, s.color ?? "#94a3b8", { status_id: s.id }));
      groups.push(make("", "No status", null, null));
      const known = new Set(ctx.statuses.map((s) => s.id));
      keysOf = (t) => [t.status_id && known.has(t.status_id) ? t.status_id : ""];
      keepEmpty = true;
      break;
    }
    case "priority":
      groups = PRIORITIES.map((p) => make(p.value, p.label, p.color, { priority: p.value }));
      keysOf = (t) => [t.priority];
      break;
    case "assignee": {
      groups = ctx.members.map((m) =>
        make(m.id, displayName(m), null, { assignee_id: m.id }),
      );
      groups.push(make("former", "Former members", null, null));
      groups.push(make("", "Unassigned", null, {}));
      const known = new Set(ctx.members.map((m) => m.id));
      keysOf = (t) =>
        t.assignee_ids.length
          ? [...new Set(t.assignee_ids.map((a) => (known.has(a) ? a : "former")))]
          : [""];
      break;
    }
    case "label": {
      groups = ctx.labels.map((l) => make(l.id, l.name, l.color, { label_id: l.id }));
      groups.push(make("", "No type", null, {}));
      const known = new Set(ctx.labels.map((l) => l.id));
      keysOf = (t) => {
        const ids = t.label_ids.filter((l) => known.has(l));
        return ids.length ? ids : [""];
      };
      break;
    }
    case "sprint": {
      groups = [...ctx.sprints]
        .sort((a, b) => a.start_date.localeCompare(b.start_date))
        .map((s) => make(s.id, s.name, null, s.completed_at ? null : { sprint_id: s.id }));
      groups.push(make("", "No sprint", null, {}));
      const known = new Set(ctx.sprints.map((s) => s.id));
      keysOf = (t) => [t.sprint_id && known.has(t.sprint_id) ? t.sprint_id : ""];
      break;
    }
    case "due": {
      const { today, doneIds } = ctx;
      groups = [
        make("overdue", "Overdue", "#ef4444", null),
        make("today", "Today", "#f59e0b", { due_date: today }),
        make("week", "Next 7 days", "#3b82f6", null),
        make("later", "Later", "#94a3b8", null),
        make("past", "Completed earlier", "#22c55e", null),
        make("", "No due date", null, {}),
      ];
      const weekEnd = addDays(today, 7);
      keysOf = (t) => {
        if (!t.due_date) return [""];
        const due = dayKey(t.due_date);
        if (due < today) return [doneIds.has(t.status_id ?? "") ? "past" : "overdue"];
        return [due === today ? "today" : due <= weekEnd ? "week" : "later"];
      };
      break;
    }
    default: {
      const field = fieldOf(ctx.fields, group);
      if (!field || !isFacet(field)) {
        // "none", or a field that no longer exists.
        groups = [make("all", "All tasks", null, {})];
        keysOf = () => ["all"];
        keepEmpty = true;
        break;
      }
      const valueOf = (t: TaskWithLabels) => ctx.extras.get(t.id)?.fields[field.id];
      if (field.type === "checkbox") {
        groups = [
          make("yes", field.name, "#22c55e", { field: { id: field.id, value: true } }),
          make("", `Not ${field.name}`, null, {}),
        ];
        keysOf = (t) => [valueOf(t) === true ? "yes" : ""];
        break;
      }
      groups = field.options.map((o) =>
        make(
          o.id,
          o.name,
          o.color,
          field.type === "select" ? { field: { id: field.id, value: o.id } } : null,
        ),
      );
      groups.push(make("", `No ${field.name}`, null, {}));
      keysOf = (t) => {
        const ids = chosenOptions(field, valueOf(t)).map((o) => o.id);
        return ids.length ? ids : [""];
      };
    }
  }

  const byKey = new Map(groups.map((g) => [g.key, g]));
  for (const t of tasks) for (const k of keysOf(t)) byKey.get(k)?.tasks.push(t);
  return groups.filter(
    (g) => g.tasks.length > 0 || (keepEmpty && g.key !== ""),
  );
}
