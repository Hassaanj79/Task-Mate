import type { HomeBlockType, Look } from "@/lib/crm/home-blocks";
import type { Conditions, ReportDef, RouteEntity, Step, TargetMetric, Trigger } from "@/lib/crm/query";

// CRM tables (migration 0029). lib/database.types.ts adds them to Database.

export type Lifecycle = "lead" | "trialing" | "customer" | "former" | "other";
export type StageKind = "open" | "won" | "lost";
export type ActivityType = "note" | "call" | "email" | "meeting" | "task";
export type Scalar = string | number | boolean | null;
export type Properties = Record<string, Scalar>;

export type CrmPipeline = {
  id: string;
  org_id: string;
  name: string;
  position: number;
  created_at: string;
};

export type CrmStage = {
  id: string;
  org_id: string;
  pipeline_id: string;
  name: string;
  kind: StageKind;
  probability: number;
  position: number;
  created_at: string;
};

type Common = {
  id: string;
  org_id: string;
  owner_id: string | null;
  hubspot_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CrmCompany = Common & {
  name: string;
  domain: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  country: string | null;
  industry: string | null;
  description: string | null;
  lifecycle: Lifecycle;
  properties: Properties;
  getrepair: Properties | null;
  getrepair_org_id: string | null;
  readonly search: string;
};

export type CrmContact = Common & {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  description: string | null;
  lifecycle: Lifecycle;
  company_id: string | null;
  properties: Properties;
  readonly name: string;
  readonly search: string;
};

export type CrmDeal = Common & {
  name: string;
  pipeline_id: string;
  stage_id: string;
  amount: number | null;
  close_date: string | null;
  description: string | null;
  lost_reason: string | null;
  /** Since migration 0064. */
  products?: DealProduct[] | null;
  company_id: string | null;
  contact_id: string | null;
  properties: Properties;
  stage_entered_at: string;
  closed_at: string | null;
  readonly search: string;
};

export type CrmActivity = Common & {
  type: ActivityType;
  subject: string | null;
  body: string | null;
  happened_at: string;
  due_date: string | null;
  done_at: string | null;
  company_id: string | null;
  contact_id: string | null;
  deal_id: string | null;
};

export type FieldEntity = "company" | "contact" | "deal";
export type FieldType =
  | "text" | "area" | "number" | "money" | "date" | "select" | "yesno" | "url" | "email" | "tel";
export type FieldFor = "all" | "leads" | "others";

/** The first of `set` that fits gives the value; records outside `only` have none. */
export type FieldRules = { only: Conditions; set: { value: string; conditions: Conditions }[]; otherwise: string | null };

export type CrmField = {
  id: string;
  org_id: string;
  entity: FieldEntity;
  key: string;
  /** false: a change to a built-in field. */
  custom: boolean;
  label: string | null;
  type: FieldType | null;
  options: string[];
  required: boolean;
  hidden: boolean;
  applies_to: FieldFor;
  /** Migration 0060. */
  section?: string | null;
  /** What fills it in by itself. Migration 0061. */
  rules?: FieldRules | null;
  position: number | null;
  created_at: string;
};

export type CrmChange = {
  id: number;
  org_id: string;
  entity: "company" | "contact" | "deal" | "activity" | "pipeline" | "stage" | "field" | "route" | "workflow" | "home" | "product";
  record_id: string;
  label: string | null;
  action: "created" | "updated" | "deleted";
  /** {"field": [before, after]} */
  changes: Record<string, [unknown, unknown]>;
  actor_id: string | null;
  via: "app" | "api" | "mcp" | "system" | "workflow" | "routing";
  /** The key, workflow or routing rule it came through. */
  api_key: string | null;
  created_at: string;
};

export type ViewSection = "leads" | "contacts" | "companies" | "deals" | "activities";

export type CrmView = {
  id: string;
  org_id: string;
  created_by: string;
  section: ViewSection;
  name: string;
  params: string;
  shared: boolean;
  created_at: string;
};

// ---- Migration 0033 ----

export type CrmRoute = {
  id: string;
  org_id: string;
  entity: RouteEntity;
  name: string;
  enabled: boolean;
  position: number;
  conditions: Conditions;
  how: "turns" | "least" | "company";
  people: string[];
  in_hours: boolean;
  created_at: string;
};

export type CrmWorkflow = {
  id: string;
  org_id: string;
  name: string;
  entity: FieldEntity;
  trigger: Trigger;
  conditions: Conditions;
  steps: Step[];
  enabled: boolean;
  once: boolean;
  recheck: boolean;
  app_url: string | null;
  enabled_at: string | null;
  created_by: string | null;
  created_at: string;
};

export type RunStatus = "running" | "waiting" | "done" | "stopped" | "failed";
export type CrmRun = {
  id: number;
  org_id: string;
  workflow_id: string;
  entity: FieldEntity;
  record_id: string;
  label: string | null;
  steps: Step[];
  step: number;
  depth: number;
  status: RunStatus;
  resume_at: string | null;
  occasion: string | null;
  log: { type?: string; ok?: boolean; text: string; at: string }[];
  created_at: string;
  finished_at: string | null;
};

type Shareable = {
  id: string;
  org_id: string;
  created_by: string | null;
  name: string;
  shared: "me" | "people" | "team";
  people: string[];
  can_edit: boolean;
  created_at: string;
  updated_at: string;
};
export type CrmReport = Shareable & { definition: ReportDef };
export type CrmDashboard = Shareable;
export type CrmDashboardItem = { dashboard_id: string; report_id: string; position: number; width: number };
/** A block of the home page: one of HOME_BLOCKS, or a report. Without show it's the way it comes. */
export type HomeBlock = { width: number; show?: Look } & ({ type: HomeBlockType } | { type: "report"; report_id: string });
export type CrmHome = { id: string; org_id: string; user_id: string | null; blocks: HomeBlock[]; given: string[] };
export type CrmTarget = { id: string; org_id: string; user_id: string | null; metric: TargetMetric; amount: number };
export type CrmAvailability = { org_id: string; user_id: string; away: boolean; max_open: number | null };

export type Performance = {
  user_id: string | null;
  new_leads: number;
  answered: number;
  response_hours: number | null;
  calls: number;
  emails: number;
  meetings: number;
  notes: number;
  followups_done: number;
  followups_late: number;
  deals_added: number;
  won: number;
  lost: number;
  won_amount: number;
  cycle_days: number | null;
  open_deals: number;
  open_amount: number;
};
export type ReportRecord = {
  id: string;
  name: string | null;
  v: number | null;
  owner_id: string | null;
  at: string;
  kind: string | null;
  link_id: string | null;
};
export type OutboxItem = {
  id: number;
  org_id: string;
  slug: string;
  workspace: string;
  kind: "assigned" | "updates";
  source: string;
  what: string;
  title: string;
  note: string | null;
  section: string | null;
  record_id: string | null;
  email: string | null;
  email_off: string[];
  email_when: "any" | "work" | "off";
  work_days: number[];
  work_start: string;
  work_end: string;
  timezone: string | null;
};

// ---- Migration 0035 ----

export type CrmLink = {
  id: string;
  org_id: string;
  company_id: string | null;
  contact_id: string | null;
  deal_id: string | null;
  task_id: string | null;
  created_by: string | null;
  created_at: string;
};

// ---- Migration 0058 ----

export type CrmInvoice = {
  id: string;
  org_id: string;
  company_id: string;
  external_id: string;
  number: string | null;
  status: string;
  amount: number;
  currency: string;
  issued_on: string;
  due_on: string | null;
  paid_on: string | null;
  description: string | null;
  url: string | null;
  created_at: string;
  updated_at: string;
};

// ---- Migration 0064 ----

export type Billing = "once" | "month" | "year";
export type Product = { id: string; name: string; price: number; billing: Billing };
type CrmProduct = Product & { org_id: string; created_at: string; updated_at: string };
/** A product as it was sold: the list can change afterwards. */
export type DealProduct = { product_id: string; name: string; billing: Billing; quantity: number; price: number };

// The database fills in or checks whatever an insert leaves out.
type Table<T> = { Row: T; Insert: Partial<T>; Update: Partial<T> };

export type CrmTables = {
  crm_pipelines: Table<CrmPipeline>;
  crm_stages: Table<CrmStage>;
  crm_companies: Table<CrmCompany>;
  crm_contacts: Table<CrmContact>;
  crm_deals: Table<CrmDeal>;
  crm_activities: Table<CrmActivity>;
  crm_changes: { Row: CrmChange; Insert: Record<string, never>; Update: Record<string, never> };
  crm_views: Table<CrmView>;
  crm_fields: Table<CrmField>;
  crm_routes: Table<CrmRoute>;
  crm_workflows: Table<CrmWorkflow>;
  crm_runs: { Row: CrmRun; Insert: Record<string, never>; Update: Record<string, never> };
  crm_reports: Table<CrmReport>;
  crm_dashboards: Table<CrmDashboard>;
  crm_dashboard_items: Table<CrmDashboardItem>;
  crm_homes: Table<CrmHome>;
  crm_links: Table<CrmLink>;
  crm_invoices: Table<CrmInvoice>;
  crm_products: Table<CrmProduct>;
  crm_targets: Table<CrmTarget>;
  crm_availability: Table<CrmAvailability>;
};

export type StageTotal = { pipeline_id: string; stage_id: string; deals: number; amount: number };
export type PersonTotal = {
  owner_id: string | null;
  won: number;
  lost: number;
  won_amount: number;
  activities: number;
};
export type StageInput = { name: string; kind: StageKind; probability: number };

export type CrmFunctions = {
  crm_stage_totals: {
    Args: { p_org: string; p_owner?: string | null; p_search?: string | null };
    Returns: StageTotal[];
  };
  crm_people_totals: { Args: { p_org: string; p_since: string }; Returns: PersonTotal[] };
  order_crm_fields: { Args: { p_org: string; p_entity: string; p_keys: string[] }; Returns: undefined };
  delete_crm_field: { Args: { p_id: string }; Returns: boolean };
  crm_property_counts: {
    Args: { p_org: string };
    Returns: { entity: FieldEntity; key: string; records: number }[];
  };
  crm_count: { Args: { p_org: string; p_source: string; p_conditions: Conditions; p_tz?: string }; Returns: number };
  run_crm_workflow: { Args: { p_id: string; p_only_count?: boolean }; Returns: number };
  crm_route_waiting: { Args: { p_org: string; p_entity: string }; Returns: number };
  set_crm_away: { Args: { p_org: string; p_away: boolean }; Returns: undefined };
  crm_workflow_totals: {
    Args: { p_org: string };
    Returns: { workflow_id: string; runs: number; waiting: number; failed: number; last_at: string }[];
  };
  crm_report: {
    Args: { p_org: string; p_def: object; p_tz?: string };
    Returns: { g: string | null; s: string | null; v: number | null; n: number }[];
  };
  crm_report_records: {
    Args: { p_org: string; p_def: object; p_at: object; p_tz?: string; p_limit?: number };
    Returns: ReportRecord[];
  };
  crm_performance: { Args: { p_org: string; p_from: string; p_to: string; p_tz?: string }; Returns: Performance[] };
  share_crm_item: {
    Args: { p_kind: "report" | "dashboard"; p_id: string; p_shared: string; p_people: string[]; p_can_edit: boolean };
    Returns: boolean;
  };
  set_crm_home: { Args: { p_org: string; p_user: string | null; p_blocks: HomeBlock[] | null }; Returns: undefined };
  take_crm_outbox: { Args: Record<string, never>; Returns: OutboxItem[] };
  done_crm_outbox: { Args: { p_ids: number[] }; Returns: undefined };
  create_crm_pipeline: {
    Args: { p_org: string; p_name: string; p_stages: StageInput[] };
    Returns: string;
  };
};
