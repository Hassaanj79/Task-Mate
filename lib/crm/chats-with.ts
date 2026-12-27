import type { FormRecord } from "@/components/crm/fields";
import type { Deal } from "@/lib/crm/service";
import type { RecordKind } from "@/lib/crm/record-layout";

/** Whose support chats belong with a record: for a deal those of its contact or, without one, of its company. */
export function chatsWith(kind: RecordKind, record: FormRecord): { contact: string } | { company: string } | null {
  if (kind === "contact") return { contact: record.id };
  if (kind === "company") return { company: record.id };
  const { contact, company } = record as Deal;
  return contact ? { contact: contact.id } : company ? { company: company.id } : null;
}
