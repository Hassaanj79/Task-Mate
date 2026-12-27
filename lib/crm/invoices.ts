import "server-only";
import { requireWrite, type ApiContext } from "@/lib/api/auth";
import { ApiError, invalid } from "@/lib/api/errors";
import type { InvoicesInput, ListInvoices } from "@/lib/crm/schemas";
import { crmError, ok } from "@/lib/crm/service";
import { INVOICE, INVOICES, type InvoiceList } from "@/lib/crm/invoice-list";
import type { CrmInvoice } from "@/lib/crm/types";

/** The company with this account in the GetRepair app. */
async function companyOf(ctx: ApiContext, account_id: string) {
  const { data, error } = await ctx.db.from("crm_companies").select("id, name").eq("org_id", ctx.orgId).eq("getrepair_org_id", account_id).maybeSingle();
  if (error) throw crmError(error);
  if (!data) throw new ApiError(404, "not_found", "No company has this account_id. Send the customer first, to /crm/customers.");
  return data;
}

const shape = ({ external_id, issued_on, due_on, paid_on, ...i }: Omit<CrmInvoice, "org_id" | "created_at">) =>
  ({ ...i, id: external_id, date: issued_on, due_date: due_on, paid_date: paid_on });

/** Adds a customer's invoices, or updates those sent before. */
export async function saveInvoices(ctx: ApiContext, { account_id, invoices }: InvoicesInput) {
  requireWrite(ctx);
  const company = await companyOf(ctx, account_id);
  const rows = invoices.map(({ id, date, due_date = null, paid_date = null, number = null, description = null, url = null, ...i }) => ({
    ...i, number, description, url, org_id: ctx.orgId, company_id: company.id, external_id: id, issued_on: date, due_on: due_date, paid_on: paid_date,
  }));
  const saved = ok(await ctx.db.from("crm_invoices").upsert(rows, { onConflict: "org_id,external_id" }).select("id"));
  return { company, saved: saved.length };
}

export async function listInvoices(ctx: ApiContext, input: ListInvoices) {
  const { limit = 50, offset = 0 } = input;
  if (input.account_id && input.company_id) throw invalid("Send company_id or account_id, not both.");
  const company = input.account_id ? (await companyOf(ctx, input.account_id)).id : input.company_id;
  let find = ctx.db.from("crm_invoices").select(`${INVOICE}, company_id, updated_at`, { count: "exact" }).eq("org_id", ctx.orgId);
  if (company) find = find.eq("company_id", company);
  const result = await find.order("issued_on", { ascending: false }).order("id").range(offset, offset + limit - 1);
  if (result.status === 416) return { data: [], total: 0, next_offset: null };
  const data = ok(result) as unknown as Omit<CrmInvoice, "org_id" | "created_at">[];
  const total = result.count ?? data.length;
  return { data: data.map(shape), total, next_offset: offset + data.length < total ? offset + data.length : null };
}

/** For a company's page; null before migration 0058. */
export async function companyInvoices(ctx: ApiContext, company_id: string): Promise<InvoiceList | null> {
  const { data, error, count } = await ctx.db.from("crm_invoices").select(INVOICE, { count: "exact" })
    .eq("org_id", ctx.orgId).eq("company_id", company_id).order("issued_on", { ascending: false }).order("id").limit(INVOICES);
  if (error?.code === "PGRST205") return null;
  if (error) throw crmError(error);
  return { list: data, total: count ?? data.length };
}
