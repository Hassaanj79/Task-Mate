import { NO_CONDITIONS, type Conditions } from "@/lib/crm/query";
import type { WorkflowInput } from "@/lib/crm/build-schemas";
import type { CrmField } from "@/lib/crm/types";

// Starting points for workflows. They open in the editor and are off until saved and turned on.

const lead: Conditions = { match: "all", rules: [{ field: "lifecycle", op: "is", value: "lead" }] };
const open: Conditions = { match: "all", rules: [{ field: "stage_kind", op: "is", value: "open" }] };
const won: Conditions = { match: "all", rules: [{ field: "stage_kind", op: "is", value: "won" }] };
const lost: Conditions = { match: "all", rules: [{ field: "stage_kind", op: "is", value: "lost" }] };
const base = { enabled: false, once: false, recheck: true };

export const BLANK: WorkflowInput = {
  ...base, name: "", entity: "contact", trigger: { type: "added" }, conditions: NO_CONDITIONS,
  steps: [{ type: "followup", title: "", who: "owner", days: 1 }],
};

/** For a field that fills itself in: a task as soon as it gets the value of its first rule. */
export function workflowFor(field: CrmField): WorkflowInput | null {
  const value = field.rules?.set[0]?.value;
  if (!value) return null;
  return {
    ...base, name: `${field.label} is ${value}`.slice(0, 80), entity: field.entity,
    trigger: { type: "changed", fields: [`p:${field.key}`] },
    conditions: { match: "all", rules: [{ field: `p:${field.key}`, op: "is", value: [value] }] },
    steps: [{ type: "task", project_id: "", title: `{{name}}: ${field.label} is ${value}`, who: "owner", days: 1, priority: "high" }],
  };
}

export const READY_WORKFLOWS: { key: string; about: string; workflow: WorkflowInput }[] = [
  {
    key: "new-lead",
    about: "A follow-up for the owner the same day, and another after three days if it's still a lead.",
    workflow: {
      ...base, name: "New lead follow-up", entity: "contact", trigger: { type: "added" }, conditions: lead,
      steps: [
        { type: "followup", title: "Contact {{name}}", who: "owner", days: 0 },
        { type: "wait", days: 3, hours: 0 },
        { type: "followup", title: "Try {{name}} again", who: "owner", days: 0 },
      ],
    },
  },
  {
    key: "quiet-deal",
    about: "Reminds the owner when an open deal has had no call, email or note for 7 days.",
    workflow: {
      ...base, name: "Quiet deals", entity: "deal", trigger: { type: "quiet", days: 7 }, conditions: open,
      steps: [
        { type: "followup", title: "Nothing happened on {{name}} for a week", who: "owner", days: 0 },
      ],
    },
  },
  {
    key: "won",
    about: "Tells everyone, and gives the owner a follow-up to start onboarding.",
    workflow: {
      ...base, name: "Deal won", entity: "deal", trigger: { type: "changed", fields: ["stage_id"] }, conditions: won,
      steps: [
        { type: "tell", who: "team", text: "{{owner}} won {{name}}" },
        { type: "followup", title: "Start onboarding for {{name}}", who: "owner", days: 1 },
      ],
    },
  },
  {
    key: "lost",
    about: "Waits 90 days after a deal is lost, then suggests trying again.",
    workflow: {
      ...base, name: "Try lost deals again", entity: "deal", trigger: { type: "changed", fields: ["stage_id"] }, conditions: lost,
      steps: [
        { type: "wait", days: 90, hours: 0 },
        { type: "followup", title: "See if {{name}} is interested now", who: "owner", days: 1 },
      ],
    },
  },
  {
    key: "closing",
    about: "Tells the owner three days before the expected close of an open deal.",
    workflow: {
      ...base, name: "Closing soon", entity: "deal", trigger: { type: "date", field: "close_date", days: -3 }, conditions: open,
      steps: [{ type: "tell", who: "owner", text: "{{name}} should close in three days" }],
    },
  },
  {
    key: "stuck",
    about: "Tells admins when an open deal stays in the same stage for 14 days.",
    workflow: {
      ...base, name: "Stuck deals", entity: "deal", trigger: { type: "stage", days: 14 }, conditions: open,
      steps: [{ type: "tell", who: "admins", text: "{{name}} has been in {{stage}} for two weeks" }],
    },
  },
];
