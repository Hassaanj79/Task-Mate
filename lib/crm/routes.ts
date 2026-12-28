import "server-only";
import { body, query, type Routes } from "@/lib/api/http";
import * as schema from "@/lib/crm/schemas";
import { listWorkflows } from "@/lib/crm/automation";
import { performanceInput, reportDef } from "@/lib/crm/build-schemas";
import { getPerformance, getReport, listReports, runReport } from "@/lib/crm/reports";
import { listInvoices, saveInvoices } from "@/lib/crm/invoices";
import { listProducts } from "@/lib/crm/products";
import { linkTask, unlink } from "@/lib/crm/links";
import * as crm from "@/lib/crm/service";

// REST routes of the CRM, under /api/v1. Keep in step with lib/crm/openapi.ts.
export const CRM_ROUTES: Routes = {
  "crm/overview": { GET: (ctx) => crm.getOverview(ctx) },
  "crm/changes": { GET: async (ctx, req) => crm.listChanges(ctx, query(req, schema.listChangesInput)) },
  "crm/fields": { GET: crm.listFields },
  "crm/workflows": { GET: listWorkflows },
  "crm/performance": { GET: async (ctx, req) => getPerformance(ctx, query(req, performanceInput)) },
  "crm/reports": {
    GET: listReports,
    // Works one out without saving it.
    POST: async (ctx, req) => runReport(ctx, await body(req, reportDef)),
  },
  "crm/reports/:id": {
    GET: async (ctx, _, id) => {
      const report = await getReport(ctx, id);
      return { ...report, result: await runReport(ctx, report.definition) };
    },
  },
  "crm/links": { POST: async (ctx, req) => linkTask(ctx, await body(req, schema.linkTaskInput)) },
  "crm/links/:id": { DELETE: (ctx, _, id) => unlink(ctx, id) },
  "crm/pipelines": {
    GET: crm.listPipelines,
    POST: async (ctx, req) => crm.createPipeline(ctx, await body(req, schema.pipelineInput)),
  },
  "crm/companies": {
    GET: async (ctx, req) => crm.listCompanies(ctx, query(req, schema.listCompaniesInput)),
    POST: async (ctx, req) => crm.createCompany(ctx, await body(req, schema.companyInput)),
  },
  "crm/companies/:id": {
    GET: (ctx, _, id) => crm.getCompany(ctx, id),
    PATCH: async (ctx, req, id) => crm.updateCompany(ctx, id, await body(req, schema.companyPatch)),
    DELETE: (ctx, _, id) => crm.deleteCompany(ctx, id),
  },
  "crm/contacts": {
    GET: async (ctx, req) => crm.listContacts(ctx, query(req, schema.listContactsInput)),
    POST: async (ctx, req) => crm.createContact(ctx, await body(req, schema.contactInput)),
  },
  "crm/contacts/:id": {
    GET: (ctx, _, id) => crm.getContact(ctx, id),
    PATCH: async (ctx, req, id) => crm.updateContact(ctx, id, await body(req, schema.contactPatch)),
    DELETE: (ctx, _, id) => crm.deleteContact(ctx, id),
  },
  "crm/customers": { POST: async (ctx, req) => crm.saveCustomer(ctx, await body(req, schema.customerInput)) },
  "crm/invoices": {
    GET: async (ctx, req) => listInvoices(ctx, query(req, schema.listInvoicesInput)),
    POST: async (ctx, req) => saveInvoices(ctx, await body(req, schema.invoicesInput)),
  },
  "crm/products": { GET: listProducts },
  "crm/deals": {
    GET: async (ctx, req) => crm.listDeals(ctx, query(req, schema.listDealsInput)),
    POST: async (ctx, req) => crm.createDeal(ctx, await body(req, schema.dealInput)),
  },
  "crm/deals/:id": {
    GET: (ctx, _, id) => crm.getDeal(ctx, id),
    PATCH: async (ctx, req, id) => crm.updateDeal(ctx, id, await body(req, schema.dealPatch)),
    DELETE: (ctx, _, id) => crm.deleteDeal(ctx, id),
  },
  "crm/activities": {
    GET: async (ctx, req) => crm.listActivities(ctx, query(req, schema.listActivitiesInput)),
    POST: async (ctx, req) => crm.createActivity(ctx, await body(req, schema.activityInput)),
  },
  "crm/activities/:id": {
    GET: (ctx, _, id) => crm.getActivity(ctx, id),
    PATCH: async (ctx, req, id) => crm.updateActivity(ctx, id, await body(req, schema.activityPatch)),
    DELETE: (ctx, _, id) => crm.deleteActivity(ctx, id),
  },
};
