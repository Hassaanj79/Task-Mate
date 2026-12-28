import type { Joined } from "@/lib/conditions";
import { PRIORITIES } from "@/lib/constants";
import type { CustomField, FieldType, Label, TaskPriority } from "@/lib/database.types";

/** What an answer fills in. "answer" is a question of the form's own. */
export type QuestionTarget =
  | "title"
  | "description"
  | "priority"
  | "start_date"
  | "due_date"
  | "label"
  | "field"
  | "answer";
export type AnswerKind = "text" | "long_text" | "email";

export type Question = {
  id: string;
  to: QuestionTarget;
  label: string;
  help: string;
  required: boolean;
  /** With `to: "field"`. */
  field_id?: string;
  /** With `to: "answer"`. */
  kind?: AnswerKind;
};

export type Form = {
  id: string;
  org_id: string;
  project_id: string;
  title: string;
  description: string;
  questions: Question[];
  button: string;
  thanks: string;
  status_id: string | null;
  priority: TaskPriority;
  assignee_ids: string[];
  audience: "link" | "workspace";
  open: boolean;
  folder_id: string | null;
  /** Who on the team can open it, besides those it's shared with. */
  access: "project" | "private";
  access_role: FormRole;
  token: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type FormRole = "view" | "edit";
/** What the person may do: 1 open it and its responses, 2 change it, 3 share and delete it. */
export type FormAccess = 1 | 2 | 3;
export type FormFolder = { id: string; org_id: string; name: string; created_by: string | null; created_at: string };
export type FormMember = { form_id: string; user_id: string; role: FormRole; created_at: string };

export type FormSubmission = {
  id: string;
  form_id: string;
  task_id: string | null;
  /** `id` is the question's, since migration 0067. */
  answers: { id?: string; label: string; value: string }[];
  user_id: string | null;
  created_at: string;
};

export type RuleOp = "is" | "is_not" | "contains" | "not_contains" | "more" | "less" | "answered" | "not_answered";
export type AutomationRule = { question: string; op: RuleOp; value: string };
export type AutomationAction =
  | { type: "chat"; channel: string; people: string[]; everyone: boolean; text: string }
  | { type: "notify"; people: string[]; text: string }
  | { type: "assign"; people: string[] }
  | { type: "status" | "priority" | "label"; value: string }
  | { type: "due"; days: number | null };
/** What happens by itself when a response comes in (migration 0067). */
export type AutomationDraft = {
  name: string;
  enabled: boolean;
  conditions: Joined<AutomationRule>;
  actions: AutomationAction[];
};
export type FormAutomation = AutomationDraft & { id: string; form_id: string; run_as: string | null; created_at: string };
export type AutomationRun = {
  id: string;
  automation_id: string;
  submission_id: string;
  task_id: string | null;
  ok: boolean;
  text: string;
  created_at: string;
};

/** What a test run did. `example`: with made-up answers. `matches`: its conditions hold for them. */
export type AutomationTest = { ok: boolean; did: string[]; example: boolean; matches: boolean };

/** A question as the person filling it in gets it. */
export type ShownQuestion = {
  id: string;
  label: string;
  help: string;
  required: boolean;
  type: FieldType | AnswerKind;
  options: { id: string; name: string }[];
};
export type ShownForm =
  | { state: "missing" | "signin" }
  | { state: "closed"; title: string }
  | { state: "open"; title: string; description: string; button: string; questions: ShownQuestion[] };

export type AnswerValue = string | number | boolean | string[];

export const PROPERTIES: { to: QuestionTarget; name: string; label: string; type: ShownQuestion["type"] }[] = [
  { to: "title", name: "Task name", label: "What do you need?", type: "text" },
  { to: "description", name: "Description", label: "Tell us more", type: "long_text" },
  { to: "priority", name: "Priority", label: "How urgent is it?", type: "select" },
  { to: "due_date", name: "Due date", label: "When do you need it by?", type: "date" },
  { to: "start_date", name: "Start date", label: "When should it start?", type: "date" },
  { to: "label", name: "Type", label: "What is it about?", type: "select" },
];

export const EXTRAS: { kind: AnswerKind; name: string; label: string }[] = [
  { kind: "text", name: "Short answer", label: "Your question" },
  { kind: "long_text", name: "Long answer", label: "Your question" },
  { kind: "email", name: "Email address", label: "Your email" },
];

const newId = () => crypto.randomUUID().slice(0, 8);

export const newQuestion = (q: Omit<Question, "id" | "help" | "required"> & Partial<Question>): Question => ({
  id: newId(),
  help: "",
  required: false,
  ...q,
});

export const startingQuestions = (): Question[] => [
  newQuestion({ to: "title", label: PROPERTIES[0].label, required: true }),
  newQuestion({ to: "description", label: PROPERTIES[1].label }),
];

/** What a question fills in, in words. null when its field was deleted. */
export function questionTarget(q: Question, fields: CustomField[]) {
  if (q.to === "field") return fields.find((f) => f.id === q.field_id)?.name ?? null;
  if (q.to === "answer") return EXTRAS.find((e) => e.kind === q.kind)?.name ?? "Short answer";
  return PROPERTIES.find((p) => p.to === q.to)?.name ?? null;
}

/** A question as people see it. */
export function shownQuestion(q: Question, fields: CustomField[], labels: Label[]): ShownQuestion {
  const field = fields.find((f) => f.id === q.field_id);
  return {
    ...q,
    type:
      q.to === "field"
        ? (field?.type ?? "text")
        : q.to === "answer"
          ? (q.kind ?? "text")
          : (PROPERTIES.find((p) => p.to === q.to)?.type ?? "text"),
    options:
      q.to === "priority"
        ? PRIORITIES.filter((p) => p.value !== "none").map((p) => ({ id: p.value, name: p.label }))
        : q.to === "label"
          ? labels.map((l) => ({ id: l.id, name: l.name }))
          : (field?.options ?? []),
  };
}

export type FormTables = {
  form_automations: {
    Row: FormAutomation;
    Insert: AutomationDraft & { form_id: string };
    Update: Partial<AutomationDraft>;
  };
  form_automation_runs: { Row: AutomationRun; Insert: Record<string, never>; Update: Record<string, never> };
  forms: {
    Row: Form;
    Insert: Pick<Form, "org_id" | "project_id" | "title"> & Partial<Form>;
    Update: Partial<Form>;
  };
  form_folders: { Row: FormFolder; Insert: Pick<FormFolder, "org_id" | "name">; Update: Pick<FormFolder, "name"> };
  form_members: { Row: FormMember; Insert: Record<string, never>; Update: Record<string, never> };
  form_submissions: { Row: FormSubmission; Insert: Record<string, never>; Update: Record<string, never> };
};
export type FormFunctions = {
  test_form_automation: { Args: { p_automation: string; p_only_me: boolean }; Returns: AutomationTest };
  get_form: { Args: { p_token: string }; Returns: ShownForm };
  submit_form: {
    Args: { p_token: string; p_id: string; p_answers: Record<string, AnswerValue> };
    Returns: { thanks: string };
  };
  set_form_access: {
    Args: { p_form: string; p_access: Form["access"]; p_role: FormRole };
    Returns: undefined;
  };
  share_form: { Args: { p_form: string; p_user: string; p_role: FormRole | null }; Returns: undefined };
};
