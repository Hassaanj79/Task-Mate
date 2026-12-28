import type { CrmField, FieldEntity, FieldFor, FieldRules, FieldType } from "@/lib/crm/types";

// The fields of companies, contacts and deals: the built-in ones, as this
// workspace changed them, and its own.

export type Field = {
  key: string;
  label: string;
  type: FieldType | "owner" | "lifecycle" | "company" | "contact" | "stage";
  wide?: boolean;
  required?: boolean;
  /** Shown even when it's empty. */
  always?: boolean;
  /** Its name in the record's `properties`. Other fields are columns of their own. */
  prop?: string;
  options?: string[];
  /** The CRM can't do without it: it can't be hidden. */
  locked?: boolean;
  hidden?: boolean;
  /** For contacts: everyone, only leads, or only the others. */
  applies?: FieldFor;
  /** The card it's in on the record's page; without one, the details. */
  section?: string;
  /** What fills it in by itself: it can't be changed by hand. */
  rules?: FieldRules;
  /** Set on the workspace's own fields. */
  id?: string;
  renamed?: boolean;
};

const BUILT_IN: Record<FieldEntity, Field[]> = {
  company: [
    { key: "name", label: "Name", type: "text", wide: true, required: true, locked: true },
    { key: "domain", label: "Website domain", type: "text" },
    { key: "phone", label: "Phone", type: "tel" },
    { key: "lifecycle", label: "Kind", type: "lifecycle", locked: true },
    { key: "owner", label: "Owner", type: "owner" },
    { key: "payments", label: "Payments (USD)", type: "money", always: true, prop: "payments" },
    { key: "industry", label: "Industry", type: "text" },
    { key: "address", label: "Address", type: "text" },
    { key: "city", label: "City", type: "text" },
    { key: "state", label: "State", type: "text" },
    { key: "zip", label: "ZIP", type: "text" },
    { key: "country", label: "Country", type: "text" },
    { key: "description", label: "Description", type: "area", wide: true },
  ],
  contact: [
    { key: "first_name", label: "First name", type: "text", locked: true },
    { key: "last_name", label: "Last name", type: "text" },
    { key: "email", label: "Email", type: "email" },
    { key: "phone", label: "Phone", type: "tel" },
    { key: "company_id", label: "Company", type: "company" },
    { key: "job_title", label: "Job title", type: "text" },
    { key: "lifecycle", label: "Kind", type: "lifecycle", locked: true },
    { key: "owner", label: "Owner", type: "owner" },
    { key: "description", label: "Description", type: "area", wide: true },
  ],
  deal: [
    { key: "name", label: "Name", type: "text", wide: true, required: true, locked: true },
    { key: "stage", label: "Stage", type: "stage", wide: true, locked: true },
    { key: "amount", label: "Amount (USD)", type: "money" },
    { key: "close_date", label: "Expected close", type: "date" },
    { key: "company_id", label: "Company", type: "company" },
    { key: "contact_id", label: "Contact", type: "contact" },
    { key: "owner", label: "Owner", type: "owner" },
    // A deal can't be won without it (migration 0064).
    { key: "stripe_url", label: "Stripe link", type: "url", prop: "stripe_url", locked: true },
    { key: "description", label: "Description", type: "area", wide: true },
  ],
};

export const TYPE_LABEL: Record<Field["type"], string> = {
  text: "Text",
  area: "Long text",
  number: "Number",
  money: "Money (USD)",
  date: "Date",
  select: "Choices",
  yesno: "Yes or no",
  url: "Link",
  email: "Email address",
  tel: "Phone number",
  owner: "Team member",
  lifecycle: "Kind",
  company: "Company",
  contact: "Contact",
  stage: "Stage",
};

/** Types that can be left empty or not; the others always have a value or are optional by nature. */
export const canRequire = (f: Pick<Field, "type">) =>
  !["owner", "lifecycle", "company", "contact", "stage"].includes(f.type);

/** The key of one of the workspace's own fields on the screens: a property may be called like a built-in field. */
const ownKey = (id: string) => `f_${id}`;

/** All of them in order, the hidden ones too. */
export function allFields(entity: FieldEntity, rows: CrmField[]): Field[] {
  const mine = rows.filter((r) => r.entity === entity);
  const changed = new Map(mine.filter((r) => !r.custom).map((r) => [r.key, r]));
  const placed = [
    ...BUILT_IN[entity].map((f, i) => {
      const r = changed.get(f.key);
      const field: Field = {
        ...f,
        applies: r?.applies_to ?? "all",
        section: r?.section?.trim() || undefined,
        ...(r?.label && { label: r.label, renamed: true }),
        required: f.required || (r?.required ?? false),
        hidden: !f.locked && (r?.hidden ?? false),
      };
      return { at: r?.position ?? i, field };
    }),
    ...mine
      .filter((r) => r.custom)
      .map((r, i) => ({
        at: r.position ?? 1000 + i,
        field: {
          key: ownKey(r.id),
          id: r.id,
          prop: r.key,
          label: r.label!,
          type: r.type!,
          options: r.options,
          required: r.required,
          hidden: r.hidden,
          applies: r.applies_to,
          section: r.section?.trim() || undefined,
          rules: r.rules ?? undefined,
          wide: r.type === "area",
          always: true,
        } satisfies Field,
      })),
  ];
  return placed.sort((a, b) => a.at - b.at).map((p) => p.field);
}

/** The ones on screen, for a contact depending on whether it's a lead. */
export function shownFields(entity: FieldEntity, rows: CrmField[], lifecycle?: string): Field[] {
  return allFields(entity, rows).filter(
    (f) =>
      !f.hidden &&
      (lifecycle === undefined || f.applies === "all" || (f.applies === "leads") === (lifecycle === "lead")),
  );
}

/** The sections these fields are in, in order. The same name in other capitals is the same section. */
export function sectionsOf(fields: Field[]): string[] {
  const names = new Map<string, string>();
  for (const { section } of fields) if (section && !names.has(section.toLowerCase())) names.set(section.toLowerCase(), section);
  return [...names.values()];
}

/** What the database knows a field by. */
export const storedKey = (f: Field) => (f.id ? f.prop! : f.key);
