import type { Priority, Rule, RuleOp, Step, Trigger, WorkflowDraft } from "@/lib/support/types";

// What a workflow can look at and do. The database checks and runs them (migration 0053).

export const TRIGGERS: Record<Trigger, string> = {
  opened: "A customer opens the chat to write (first message)",
  started: "A customer sends the first message",
  message: "A customer sends any message",
  waiting: "A customer waits for an answer",
  closed: "A conversation is closed",
  rated: "A customer rates a conversation",
};
export const OPS: Record<RuleOp, string> = {
  contains: "contains", contains_not: "doesn't contain", is: "is", is_not: "isn't", known: "is known", unknown: "isn't known",
};
export const needsValue = (op: RuleOp) => op !== "known" && op !== "unknown";

type Field = { label: string; ops: RuleOp[]; hint?: string; options?: [value: string, label: string][]; only?: Trigger; not?: Trigger };
const TEXT: RuleOp[] = ["contains", "contains_not"];
const FACT: RuleOp[] = ["is", "is_not", "contains", "contains_not", "known", "unknown"];
const YES: Field["options"] = [["yes", "Yes"], ["no", "No"]];
export const FIELDS: Record<string, Field> = {
  message: { label: "Their message", ops: TEXT, hint: "refund, invoice, payment", not: "opened" },
  plan: { label: "Plan", ops: FACT, hint: "Pro, Enterprise" },
  status: { label: "Account status", ops: FACT, hint: "cancelled, past_due" },
  kind: { label: "Kind in the CRM", ops: ["is", "is_not", "known", "unknown"], options: [["lead", "Lead"], ["trialing", "Trialing"], ["customer", "Customer"], ["former", "Former customer"], ["other", "Other"]] },
  hours: { label: "Opening hours", ops: ["is"], options: [["open", "Open now"], ["closed", "Closed now"]] },
  online: { label: "Someone in the team is online", ops: ["is"], options: YES },
  assigned: { label: "Someone takes care of it", ops: ["is"], options: YES },
  returning: { label: "Wrote to you before", ops: ["is"], options: YES },
  email: { label: "Email address", ops: ["known", "unknown", "contains", "contains_not"], hint: "@example.com" },
  page: { label: "Page they were on", ops: TEXT, hint: "/pricing" },
  country: { label: "Country", ops: ["is", "is_not"], hint: "US, CA (two letters)" },
  language: { label: "Language of the browser", ops: TEXT, hint: "es, fr" },
  tags: { label: "Tags", ops: [...TEXT, "known", "unknown"], hint: "billing" },
  priority: { label: "Priority", ops: ["is", "is_not"], options: [["urgent", "Urgent"], ["high", "High"], ["normal", "Normal"], ["low", "Low"]] },
  rating: { label: "Rating (1 is worst, 5 is best)", ops: ["is", "is_not"], hint: "1, 2", only: "rated" },
};
export function newRule(field: string): Rule {
  const { ops, options } = FIELDS[field];
  return { field, op: ops[0], value: options?.[0][0] ?? "" };
}

export const STEPS: Record<Step["type"], string> = {
  reply: "Send a message",
  ask: "Ask with buttons",
  wait: "Wait",
  priority: "Set the priority",
  tag: "Add a tag",
  untag: "Remove a tag",
  assign: "Give it to",
  tell: "Notify",
  note: "Leave a note for the team",
  close: "Close the conversation",
};
export function newStep(type: Step["type"]): Step {
  if (type === "reply" || type === "note") return { type, text: "" };
  if (type === "ask") return { type, text: "", choices: [{ label: "", steps: [] }, { label: "", steps: [] }] };
  if (type === "wait") return { type, minutes: 5, until: "team" };
  if (type === "priority") return { type, value: "high" satisfies Priority };
  if (type === "tag" || type === "untag") return { type, value: "" };
  if (type === "assign") return { type, to: "online" };
  if (type === "tell") return { type, who: "team", text: "" };
  return { type: "close" };
}
function missingIn(steps: Step[]): string | null {
  for (const [i, s] of steps.entries()) {
    const last = i === steps.length - 1;
    if (("text" in s && !s.text.trim()) || ("value" in s && !s.value.trim())) return "Fill in every step, or remove it.";
    if (s.type === "assign" && s.to === "people" && !s.people?.length) return "Choose who gets the conversation.";
    if (s.type === "wait" && !(s.minutes >= 1 && s.minutes <= 10_080)) return "Wait between a minute and a week.";
    if (s.type === "wait" && last) return "Add what happens after the wait.";
    if (s.type === "ask") {
      const labels = s.choices.map((c) => c.label.trim().toLowerCase());
      if (!last) return "A question is always the last step. Put what comes next under its buttons.";
      if (!labels.length || labels.includes("")) return "Give each button a text.";
      if (new Set(labels).size < labels.length) return "Give each button its own text.";
      for (const c of s.choices) {
        const wrong = missingIn(c.steps);
        if (wrong) return wrong;
      }
    }
  }
  return null;
}
/** What still has to be filled in, or null. */
export function missing(d: WorkflowDraft): string | null {
  if (!d.name.trim()) return "Give the workflow a name.";
  if (d.trigger === "waiting" && !(d.minutes && d.minutes >= 1 && d.minutes <= 10_080)) return "Say after how many minutes, up to a week.";
  if (d.conditions.rules.some((r) => needsValue(r.op) && !r.value.trim())) return "Fill in every condition, or remove it.";
  if (d.steps.length === 0) return "Add at least one step.";
  if (d.trigger === "opened" && d.steps[0].type !== "reply" && d.steps[0].type !== "ask") return "Begin with a message or a question: that's what the customer sees first.";
  return missingIn(d.steps);
}

const base = { site_id: null, minutes: null, once: true, enabled: false } as const;
const all = (...rules: Rule[]): WorkflowDraft["conditions"] => ({ match: "all", rules });
export const BLANK: WorkflowDraft = { ...base, name: "", trigger: "started", conditions: all(), steps: [{ type: "reply", text: "" }] };

/** Starting points. They open in the editor and are off until saved and turned on. */
export const READY: { about: string; draft: WorkflowDraft }[] = [
  {
    about: "Greets people when they open the chat and sends them the right way with buttons. Choose your own people for each.",
    draft: {
      ...base, name: "Welcome and routing", trigger: "opened", conditions: all(),
      steps: [
        { type: "reply", text: "Hi {{name}}, welcome to {{website}}!" },
        {
          type: "ask", text: "What can we help you with?",
          choices: [
            { label: "I need help", steps: [{ type: "tag", value: "help" }, { type: "assign", to: "online" }, { type: "reply", text: "Sure. Tell us what's going on, and add a screenshot if you can." }] },
            { label: "Billing", steps: [{ type: "tag", value: "billing" }, { type: "priority", value: "high" }, { type: "reply", text: "What is it about? Someone will look into it." }] },
            { label: "I'd like a demo", steps: [{ type: "tag", value: "sales" }, { type: "tell", who: "admins", text: "Someone would like a demo" }, { type: "reply", text: "Great! Leave your email address and a time that suits you." }] },
          ],
        },
      ],
    },
  },
  {
    about: "Says sorry for the wait after 5 minutes, and makes it urgent after 10 more.",
    draft: { ...base, name: "Keep them posted", trigger: "started", conditions: all(), steps: [{ type: "wait", minutes: 5, until: "team" }, { type: "reply", text: "Sorry for the wait, {{name}}. We'll be with you as soon as we can." }, { type: "wait", minutes: 10, until: "team" }, { type: "priority", value: "urgent" }, { type: "tell", who: "team", text: "Nobody answered for 15 minutes" }] },
  },
  {
    about: "An answer right away when someone writes outside your opening hours.",
    draft: { ...base, name: "Outside opening hours", trigger: "started", conditions: all({ field: "hours", op: "is", value: "closed" }), steps: [{ type: "reply", text: "Hi {{name}}, thanks for writing! We're closed right now and will answer as soon as we're back." }] },
  },
  {
    about: "Tells the customer you'll be back when nobody in the team is online.",
    draft: { ...base, name: "Nobody online", trigger: "started", conditions: all({ field: "online", op: "is", value: "no" }), steps: [{ type: "reply", text: "Hi {{name}}, nobody is at the desk right now. We've got your message and will get back to you here." }] },
  },
  {
    about: "Puts customers on your better plans first. Change the plan names to yours.",
    draft: { ...base, name: "Best plans first", trigger: "started", conditions: all({ field: "plan", op: "contains", value: "pro, enterprise" }), steps: [{ type: "priority", value: "high" }, { type: "tag", value: "vip" }] },
  },
  {
    about: "Marks conversations with customers who cancelled and tells the admins.",
    draft: { ...base, name: "Cancelled customer writes", trigger: "started", conditions: all({ field: "status", op: "contains", value: "cancel" }), steps: [{ type: "priority", value: "high" }, { type: "tag", value: "win back" }, { type: "tell", who: "admins", text: "A cancelled customer is writing" }] },
  },
  {
    about: "Tags questions about invoices, payments and refunds.",
    draft: { ...base, name: "Questions about money", trigger: "message", conditions: all({ field: "message", op: "contains", value: "invoice, refund, payment, billing, charged" }), steps: [{ type: "tag", value: "billing" }] },
  },
  {
    about: "Makes it urgent and tells the team when nobody answers for 10 minutes in opening hours.",
    draft: { ...base, once: false, name: "Waiting too long", trigger: "waiting", minutes: 10, conditions: all({ field: "hours", op: "is", value: "open" }), steps: [{ type: "priority", value: "urgent" }, { type: "tell", who: "team", text: "Waiting for 10 minutes" }] },
  },
  {
    about: "Tells the admins when a conversation is rated terrible or bad.",
    draft: { ...base, name: "Bad rating", trigger: "rated", conditions: all({ field: "rating", op: "is", value: "1, 2" }), steps: [{ type: "tag", value: "bad rating" }, { type: "tell", who: "admins", text: "A bad rating from" }] },
  },
];
