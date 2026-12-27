import { todayKey } from "@/lib/dates";
import type { CrmInvoice } from "@/lib/crm/types";
import { statusText } from "@/lib/support/account";

// Invoices as the CRM and Support show them.

export const INVOICE = "id, external_id, number, status, amount, currency, issued_on, due_on, paid_on, description, url";
/** The newest that are shown. */
export const INVOICES = 100;
export type Invoice = Omit<CrmInvoice, "org_id" | "company_id" | "created_at" | "updated_at">;
export type InvoiceList = { list: Invoice[]; total: number };

export function invoiceStatus(i: Pick<Invoice, "status" | "due_on">, today = todayKey()): { text: string; tone: "good" | "warn" | "info" | "neutral" } {
  const s = i.status.toLowerCase();
  if (/unpaid|open|due|pending|sent/.test(s)) {
    const late = /past.?due|overdue/.test(s) || (i.due_on !== null && i.due_on < today);
    return late ? { text: "Overdue", tone: "warn" } : { text: statusText(i.status), tone: "info" };
  }
  if (/fail|uncollectible|declined/.test(s)) return { text: statusText(i.status), tone: "warn" };
  if (/^(paid|succeeded)$/.test(s)) return { text: statusText(i.status), tone: "good" };
  return { text: statusText(i.status), tone: "neutral" };
}

export const amountOf = (i: Pick<Invoice, "amount" | "currency">) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: i.currency }).format(i.amount);
