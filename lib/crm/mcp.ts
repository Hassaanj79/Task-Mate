import "server-only";
import type { z } from "zod";
import type { ApiContext } from "@/lib/api/auth";
import { id } from "@/lib/api/schemas";
import * as schema from "@/lib/crm/schemas";
import { listWorkflows } from "@/lib/crm/automation";
import { performanceInput, reportDef } from "@/lib/crm/build-schemas";
import { getPerformance, getReport, listReports, runReport } from "@/lib/crm/reports";
import { listProducts } from "@/lib/crm/products";
import { linkTask, unlink } from "@/lib/crm/links";
import { tasksOf } from "@/lib/crm/record-tasks";
import * as crm from "@/lib/crm/service";

export type AddTool = <S extends z.ZodRawShape>(
  kind: "read" | "write",
  name: string,
  description: string,
  shape: S,
  run: (args: z.output<z.ZodObject<S>>) => Promise<unknown>,
) => void;

/** CRM tools for the MCP server. Deleting is left to the app and the REST API. */
export function addCrmTools(tool: AddTool, ctx: ApiContext) {
  tool("read", "crm_overview", "Deals, money and win rate per pipeline and stage.", {}, () =>
    crm.getOverview(ctx),
  );
  tool(
    "read",
    "list_crm_fields",
    "Fields of companies, contacts and deals, with the workspace's own. Set those with in_properties through `properties`, by name.",
    {},
    () => crm.listFields(ctx),
  );
  tool("read", "list_companies", "Find CRM companies.", schema.listCompaniesInput.shape, (a) =>
    crm.listCompanies(ctx, a),
  );
  tool("read", "list_contacts", "Find CRM contacts (people).", schema.listContactsInput.shape, (a) =>
    crm.listContacts(ctx, a),
  );
  tool("read", "list_deals", "Find CRM deals.", schema.listDealsInput.shape, (a) => crm.listDeals(ctx, a));
  tool(
    "read",
    "list_activities",
    "Notes, calls, emails, meetings and follow-ups. Follow-ups still to do: type task, done false.",
    schema.listActivitiesInput.shape,
    (a) => crm.listActivities(ctx, a),
  );
  tool(
    "read",
    "get_company",
    "One company with its contacts, deals, tasks and latest activities.",
    { company_id: id },
    async ({ company_id }) => {
      const [company, contacts, deals, activities, tasks] = await Promise.all([
        crm.getCompany(ctx, company_id),
        crm.listContacts(ctx, { company_id }),
        crm.listDeals(ctx, { company_id }),
        crm.listActivities(ctx, { company_id, limit: 10 }),
        tasksOf(ctx, { company_id }),
      ]);
      return { ...company, contacts: contacts.data, deals: deals.data, tasks, activities: activities.data };
    },
  );
  tool(
    "read",
    "get_contact",
    "One contact with their deals, tasks and latest activities.",
    { contact_id: id },
    async ({ contact_id }) => {
      const [contact, deals, activities, tasks] = await Promise.all([
        crm.getContact(ctx, contact_id),
        crm.listDeals(ctx, { contact_id }),
        crm.listActivities(ctx, { contact_id, limit: 10 }),
        tasksOf(ctx, { contact_id }),
      ]);
      return { ...contact, deals: deals.data, tasks, activities: activities.data };
    },
  );
  tool("read", "get_deal", "One deal with its tasks and latest activities.", { deal_id: id }, async ({ deal_id }) => {
    const [deal, activities, tasks] = await Promise.all([
      crm.getDeal(ctx, deal_id),
      crm.listActivities(ctx, { deal_id, limit: 10 }),
      tasksOf(ctx, { deal_id }),
    ]);
    return { ...deal, tasks, activities: activities.data };
  });
  tool(
    "read",
    "list_crm_changes",
    "The CRM's change log, latest first: who changed what, from what to what, and how.",
    schema.listChangesInput.shape,
    (a) => crm.listChanges(ctx, a),
  );

  tool(
    "read",
    "crm_performance",
    "Each person's leads, response time, activities, deals and win rate in a period, with the period before and targets.",
    performanceInput.shape,
    (a) => getPerformance(ctx, a),
  );
  tool("read", "list_crm_reports", "Saved CRM reports.", {}, () => listReports(ctx));
  tool("read", "get_crm_report", "A saved CRM report with its numbers.", { report_id: id }, async ({ report_id }) => {
    const report = await getReport(ctx, report_id);
    return { ...report, result: await runReport(ctx, report.definition) };
  });
  tool(
    "read",
    "run_crm_report",
    "Count, add up or average CRM records, grouped any way. Example: won money by month is source deal, measure {how: sum, field: amount}, group {field: closed_at, by: month}, conditions {match: all, rules: [{field: stage_kind, op: is, value: won}]}.",
    { report: reportDef },
    ({ report }) => runReport(ctx, report),
  );
  tool("read", "list_crm_workflows", "The CRM's workflows, whether they're on, and how many times they ran.", {}, () =>
    listWorkflows(ctx),
  );

  tool(
    "write",
    "create_company",
    "Add a company. Look for it with list_companies first.",
    schema.companyInput.shape,
    (a) => crm.createCompany(ctx, a),
  );
  tool(
    "write",
    "update_company",
    "Change a company. Only the fields you send are changed.",
    { id, ...schema.companyPatch.shape },
    ({ id, ...a }) => crm.updateCompany(ctx, id, a),
  );
  tool(
    "write",
    "create_contact",
    "Add a contact. Look for them with list_contacts first.",
    schema.contactInput.shape,
    (a) => crm.createContact(ctx, a),
  );
  tool(
    "write",
    "update_contact",
    "Change a contact. Only the fields you send are changed.",
    { id, ...schema.contactPatch.shape },
    ({ id, ...a }) => crm.updateContact(ctx, id, a),
  );
  tool("read", "list_products", "What the workspace sells, with prices in USD. Put them in a deal with create_deal or update_deal.", {}, () =>
    listProducts(ctx),
  );
  tool("write", "create_deal", "Add a deal.", schema.dealInput.shape, (a) => crm.createDeal(ctx, a));
  tool(
    "write",
    "update_deal",
    "Change a deal, or move it to another stage. Only the fields you send are changed. Winning it needs its Stripe link and at least one product: ask the person for them, never make them up.",
    { id, ...schema.dealPatch.shape },
    ({ id, ...a }) => crm.updateDeal(ctx, id, a),
  );
  tool(
    "write",
    "log_activity",
    "Log a note, call, email or meeting, or plan a follow-up (type task), on a company, contact or deal.",
    schema.activityInput.shape,
    (a) => crm.createActivity(ctx, a),
  );
  tool(
    "write",
    "update_activity",
    "Change an activity, or finish a follow-up with done true.",
    { id, ...schema.activityPatch.shape },
    ({ id, ...a }) => crm.updateActivity(ctx, id, a),
  );
  tool(
    "write",
    "link_task",
    "Link a task to a company, contact or deal of the CRM. create_task can also do it right away.",
    schema.linkTaskInput.shape,
    (a) => linkTask(ctx, a),
  );
  tool(
    "write",
    "unlink_task",
    "Remove a link between a task and the CRM, by the link_id in the task's crm list. Both stay.",
    { link_id: id },
    (a) => unlink(ctx, a.link_id),
  );
}
