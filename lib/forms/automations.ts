import { groupsOf } from "@/lib/conditions";
import type { AutomationAction, AutomationDraft, AutomationRule, RuleOp, ShownQuestion } from "@/lib/forms/types";

// What can be put together in a form's automation. The database runs them, and
// checks them again (migration 0067).

export const ACTIONS: Record<AutomationAction["type"], string> = {
  chat: "Send a chat message",
  notify: "Notify people",
  assign: "Give the task to people",
  status: "Set the task's status",
  priority: "Set the task's priority",
  label: "Add a type to the task",
  due: "Set the task's due date",
};

export const OPS: Record<RuleOp, string> = {
  is: "is",
  is_not: "is not",
  contains: "contains",
  not_contains: "doesn't contain",
  more: "is more than",
  less: "is less than",
  answered: "was answered",
  not_answered: "wasn't answered",
};

export const BLANK: AutomationDraft = { name: "", enabled: true, conditions: { match: "all", rules: [] }, actions: [] };

export function opsFor(q: ShownQuestion): RuleOp[] {
  const either: RuleOp[] = ["answered", "not_answered"];
  if (q.type === "checkbox") return either;
  if (q.type === "select" || q.type === "multi_select") return ["is", "is_not", ...either];
  if (q.type === "date") return ["is", "is_not", ...either];
  if (q.type === "number") return ["is", "is_not", "more", "less", ...either];
  return ["contains", "not_contains", "is", "is_not", "more", "less", ...either];
}

export const newRule = (q: ShownQuestion): AutomationRule => ({ question: q.id, op: opsFor(q)[0], value: "" });

export function newAction(type: AutomationAction["type"]): AutomationAction {
  switch (type) {
    case "chat":
      return { type, channel: "", people: [], everyone: false, text: "" };
    case "notify":
      return { type, people: [], text: "" };
    case "assign":
      return { type, people: [] };
    case "due":
      return { type, days: null };
    default:
      return { type, value: "" };
  }
}

/** A place in a message: shown by name, saved by code so that renaming a question is fine. */
export type Token = { name: string; code: string };

export function tokensOf(questions: ShownQuestion[]): Token[] {
  const tokens: Token[] = [
    { name: "Form name", code: "form" },
    { name: "All answers", code: "answers" },
    { name: "Link to the task", code: "task" },
  ];
  for (const q of questions) {
    const label = q.label.replace(/[{}\s]+/g, " ").trim() || "Question";
    let name = label;
    for (let n = 2; tokens.some((t) => t.name.toLowerCase() === name.toLowerCase()); n++) name = `${label} (${n})`;
    tokens.push({ name, code: `q:${q.id}` });
  }
  return tokens;
}

const PLACE = /\{\{([^{}]*)\}\}/g;

export function toTokens(text: string, tokens: Token[]) {
  const unknown: string[] = [];
  const done = text.replace(PLACE, (whole, name: string) => {
    const t = tokens.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
    if (!t) unknown.push(name.trim());
    return t ? `{{${t.code}}}` : whole;
  });
  return { text: done, unknown };
}

export const fromTokens = (text: string, tokens: Token[]) =>
  text.replace(PLACE, (whole, code: string) => {
    const t = tokens.find((x) => x.code === code);
    return t ? `{{${t.name}}}` : code.startsWith("q:") ? "{{Removed question}}" : whole;
  });

/** What's still to fill in, in words, or null. */
export function missing(d: AutomationDraft, questions: ShownQuestion[], tokens: Token[]): string | null {
  if (!d.name.trim()) return "Give the automation a name.";
  for (const r of d.conditions.rules) {
    const q = questions.find((x) => x.id === r.question);
    if (!q) return "A condition is about a question that was removed. Choose another one.";
    if (r.op === "answered" || r.op === "not_answered") continue;
    if (!r.value.trim() || (q.options.length > 0 && !q.options.some((o) => o.id === r.value))) return `Fill in the condition about “${q.label}”.`;
  }
  if (d.actions.length === 0) return "Add at least one action.";
  for (const a of d.actions) {
    if (a.type === "chat" && !a.channel) return "Choose a chat channel.";
    if ((a.type === "notify" || a.type === "assign") && a.people.length === 0) return `Choose people for “${ACTIONS[a.type]}”.`;
    if ("people" in a && a.people.length > 50) return "Choose up to 50 people.";
    if ("text" in a) {
      if (!a.text.trim()) return "Write what the message says.";
      const { unknown } = toTokens(a.text, tokens);
      if (unknown.length > 0) return `There's nothing called {{${unknown[0]}}} to put in the message.`;
    }
    if ("value" in a && !a.value) return `Choose something for “${ACTIONS[a.type]}”.`;
    if (a.type === "due" && (a.days === null || a.days < 0 || a.days > 999)) return "Say after how many days the task is due.";
  }
  return null;
}

/** The question that would need two answers at once, in conditions joined by AND. */
export function neverTrue(conditions: AutomationDraft["conditions"], questions: ShownQuestion[]): string | null {
  for (const group of groupsOf(conditions)) {
    const is = group.filter((r) => r.op === "is" && r.value);
    for (const r of is) {
      const q = questions.find((x) => x.id === r.question);
      if (q?.type === "select" && is.some((x) => x.question === r.question && x.value !== r.value)) return q.label;
    }
  }
  return null;
}
