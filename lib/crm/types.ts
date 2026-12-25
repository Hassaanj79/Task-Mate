// CRM tables (migration 0029). lib/database.types.ts adds them to Database.

export type Lifecycle = "lead" | "customer" | "former" | "other";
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

export type CrmChange = {
  id: number;
  org_id: string;
  entity: "company" | "contact" | "deal" | "activity" | "pipeline" | "stage";
  record_id: string;
  label: string | null;
  action: "created" | "updated" | "deleted";
  /** {"field": [before, after]} */
  changes: Record<string, [unknown, unknown]>;
  actor_id: string | null;
  via: "app" | "api" | "mcp" | "system";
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
  create_crm_pipeline: {
    Args: { p_org: string; p_name: string; p_stages: StageInput[] };
    Returns: string;
  };
};
