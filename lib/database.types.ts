// Hand-maintained types mirroring supabase/migrations/0001_init.sql.
// Regenerate with `supabase gen types typescript` if the schema changes.

import type { ChatFunctions, ChatTables } from "@/lib/chat/types";
import type { PushFunctions } from "@/lib/push/types";
import type { CrmFunctions, CrmTables } from "@/lib/crm/types";
import type { DesignFunctions, DesignTables } from "@/lib/design/types";
import type { DocFunctions, DocTables } from "@/lib/docs/types";
import type { EmailChoices } from "@/lib/email/hours";
import type { FormFunctions, FormTables } from "@/lib/forms/types";
import type { Report } from "@/lib/reports";
import type { SupportFunctions, SupportTables } from "@/lib/support/types";
import type { PlanTask } from "@/lib/workload";

export type OrgRole = "owner" | "admin" | "member" | "guest";
/** What access is given to, per person (migration 0075). */
export type AccessModule = "tasks" | "crm" | "chat" | "support" | "design" | "api";
export type ModuleAccess = Partial<Record<AccessModule, "none" | "view" | "edit">>;
export type TaskPriority = "none" | "low" | "medium" | "high" | "urgent";
export type TaskType = "task" | "bug" | "feature" | "story" | "improvement";
export type StatusCategory = "todo" | "active" | "done";
export type InviteStatus = "pending" | "accepted" | "revoked";

// Tiptap document JSON (loosely typed)
export type RichText = { type: "doc"; content?: unknown[] } | null;

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  phone: string | null;
  job_title: string | null;
  bio: string | null;
  timezone: string | null;
  /** Emails about tasks. Missing until migration 0023 is applied. */
  email_notifications?: boolean;
  /** Which emails and when: see lib/email/hours.ts. Missing until migration 0031. */
  email_off?: string[];
  /** What not to push: see lib/push/kinds.ts. Missing until migration 0045. */
  push_off?: string[];
  email_when?: "any" | "work" | "off";
  work_days?: number[];
  work_start?: string;
  work_end?: string;
  created_at: string;
}

export type Organization = {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  website: string | null;
  business_type: string | null;
  company_size: string | null;
  description: string | null;
  created_by: string;
  created_at: string;
}

export type OrganizationMember = {
  id: string;
  org_id: string;
  user_id: string;
  role: OrgRole;
  access: ModuleAccess;
  /** Not there before migration 0076. */
  team_id?: string | null;
  /** What differs from the team for this person. */
  own_access?: ModuleAccess;
  created_at: string;
}

/** A group of people with the same modules. */
export type Team = {
  id: string;
  org_id: string;
  name: string;
  access: ModuleAccess;
  created_at: string;
}

export type Invitation = {
  id: string;
  org_id: string;
  email: string;
  role: OrgRole;
  access: ModuleAccess;
  /** Not there before migration 0076. */
  team_id?: string | null;
  /** What differs from the team for this person. */
  own_access?: ModuleAccess;
  token: string;
  status: InviteStatus;
  invited_by: string;
  created_at: string;
  expires_at: string;
}

export type ApiKey = {
  id: string;
  org_id: string;
  name: string;
  /** First characters, to tell keys apart. */
  prefix: string;
  /** SHA-256 of the key. Write-only for the app. */
  key_hash: string;
  can_write: boolean;
  created_by: string;
  created_at: string;
  last_used_at: string | null;
  /** The app someone signed in to; null for a key. */
  client_id: string | null;
}

export type Project = {
  id: string;
  org_id: string;
  parent_id: string | null;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  visibility: "workspace" | "private";
  archived: boolean;
  archived_at: string | null;
  created_by: string;
  created_at: string;
}

export type ProjectMember = {
  project_id: string;
  user_id: string;
  org_id: string;
  added_by: string | null;
  created_at: string;
}

export type TaskStatus = {
  id: string;
  org_id: string;
  project_id: string;
  name: string;
  color: string | null;
  position: number;
  category: StatusCategory;
}

export type Label = {
  id: string;
  org_id: string;
  name: string;
  color: string | null;
}

export type Task = {
  id: string;
  org_id: string;
  project_id: string;
  status_id: string | null;
  parent_id: string | null;
  title: string;
  description: RichText;
  type: TaskType;
  priority: TaskPriority;
  /** Primary (first) assignee; the full set is in task_assignees. */
  assignee_id: string | null;
  start_date: string | null;
  due_date: string | null;
  /** Missing until migration 0024 is applied. */
  estimate_minutes?: number | null;
  /** Kept by the database. Missing until migration 0026 is applied. */
  completed_at?: string | null;
  /** Missing until migration 0027 is applied. */
  sprint_id?: string | null;
  position: number;
  archived_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type TaskAssignee = {
  task_id: string;
  user_id: string;
  org_id: string;
  assigned_at: string;
}

export type TaskFollower = {
  task_id: string;
  user_id: string;
  org_id: string;
  created_at: string;
}

export type TaskLabel = {
  task_id: string;
  label_id: string;
  org_id: string;
}

export type Comment = {
  id: string;
  org_id: string;
  task_id: string;
  author_id: string;
  body: RichText;
  created_at: string;
}

export type Attachment = {
  id: string;
  org_id: string;
  task_id: string;
  storage_path: string;
  file_name: string;
  uploaded_by: string;
  created_at: string;
}

export type Notification = {
  id: string;
  org_id: string;
  recipient_id: string;
  actor_id: string | null;
  type: string;
  task_id: string | null;
  comment_id: string | null;
  company_id: string | null;
  contact_id: string | null;
  deal_id: string | null;
  body: string | null;
  read: boolean;
  created_at: string;
};

export type Automation = {
  id: string;
  org_id: string;
  project_id: string | null;
  name: string;
  enabled: boolean;
  trigger: Record<string, unknown>;
  conditions: Record<string, unknown>;
  actions: Record<string, unknown>[];
  run_count: number;
  last_run_at: string | null;
  created_by: string | null;
  created_at: string;
};

export type AutomationRun = {
  id: string;
  org_id: string;
  automation_id: string | null;
  task_id: string | null;
  status: string;
  event_id: string | null;
  event: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
};

export type ActivityLog = {
  id: string;
  org_id: string;
  task_id: string | null;
  actor_id: string | null;
  action: string;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export type SavedView = {
  id: string;
  org_id: string;
  project_id: string;
  name: string;
  layout: "board" | "list" | "calendar" | "timeline";
  /** URL parameters of the view; read with viewFromRecord. */
  config: Record<string, string>;
  shared: boolean;
  created_by: string;
  created_at: string;
}

export type ChecklistItem = {
  id: string;
  org_id: string;
  task_id: string;
  title: string;
  done: boolean;
  position: number;
  created_at: string;
}

/** task_id waits for depends_on_id. */
export type TaskDependency = {
  task_id: string;
  depends_on_id: string;
  org_id: string;
  created_at: string;
}

export type TimeEntry = {
  id: string;
  org_id: string;
  task_id: string;
  user_id: string;
  started_at: string;
  /** null while the timer runs. */
  ended_at: string | null;
  note: string | null;
  created_at: string;
}

export type FieldType =
  | "text"
  | "number"
  | "date"
  | "checkbox"
  | "url"
  | "select"
  | "multi_select";
export type FieldOption = { id: string; name: string; color: string };
/** Text, dates and select options are strings; multi-select is a list of option ids. */
export type FieldValue = string | number | boolean | string[];

export type CustomField = {
  id: string;
  org_id: string;
  /** null = every project of the workspace. */
  project_id: string | null;
  name: string;
  type: FieldType;
  options: FieldOption[];
  position: number;
  created_at: string;
}

export type CustomFieldValue = {
  task_id: string;
  field_id: string;
  org_id: string;
  value: FieldValue;
}

export type TaskTemplate = {
  id: string;
  org_id: string;
  /** null = offered in every project. */
  project_id: string | null;
  name: string;
  content: Record<string, unknown>;
  has_dates: boolean;
  created_by: string | null;
  created_at: string;
}

export type RepeatUnit = "day" | "week" | "month" | "year";
export type TaskRecurrence = {
  task_id: string;
  org_id: string;
  unit: RepeatUnit;
  every: number;
  /** 1 = Monday … 7 = Sunday. */
  weekdays: number[];
  from_completion: boolean;
  until: string | null;
  month_day: number | null;
}

export type Sprint = {
  id: string;
  org_id: string;
  name: string;
  goal: string | null;
  start_date: string;
  end_date: string;
  completed_at: string | null;
  /** Set when it was finished, before unfinished tasks moved on. */
  result: SprintCounts | null;
  created_by: string | null;
  created_at: string;
}
export type SprintCounts = { tasks: number; done: number; minutes: number; done_minutes: number };

export type WorkCapacity = {
  org_id: string;
  user_id: string;
  minutes_per_day: number;
  /** 1 = Monday … 7 = Sunday. */
  weekdays: number[];
}

export type Goal = {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  owner_id: string | null;
  start_date: string;
  due_date: string | null;
  archived_at: string | null;
  created_by: string | null;
  created_at: string;
}

export type GoalTarget = {
  id: string;
  org_id: string;
  goal_id: string;
  name: string;
  kind: "number" | "check" | "tasks";
  unit: string | null;
  start_value: number;
  target_value: number;
  current_value: number;
  project_id: string | null;
  sprint_id: string | null;
  created_at: string;
}

export type GoalUpdate = {
  id: string;
  org_id: string;
  goal_id: string;
  target_id: string | null;
  user_id: string | null;
  old_value: number | null;
  new_value: number | null;
  note: string | null;
  created_at: string;
}

/** What cards and lists show about a task besides its own columns. */
export type TaskExtras = {
  task_id: string;
  org_id: string;
  project_id: string;
  estimate_minutes: number | null;
  fields: Record<string, FieldValue>;
  checklist_total: number;
  checklist_done: number;
  /** Unfinished tasks this one waits for. */
  waiting_on: number;
  repeats: boolean;
  tracked_seconds: number;
}

type Row<T> = T;
type Insert<T, Optional extends keyof T = never> = Omit<
  Partial<Pick<T, Optional>> & Omit<T, Optional>,
  never
>;
type Update<T> = Partial<T>;

// supabase-js expects every table to carry a `Relationships` field; add an
// empty one to each so query inference works without hand-writing FK metadata.
type AddRelationships<T> = { [K in keyof T]: T[K] & { Relationships: [] } };

export type Database = {
  public: {
    Tables: AddRelationships<{
      profiles: {
        Row: Row<Profile>;
        Insert: Insert<
          Profile,
          | "full_name"
          | "avatar_url"
          | "phone"
          | "job_title"
          | "bio"
          | "timezone"
          | "email_notifications"
          | "created_at"
        >;
        Update: Update<Profile>;
      };
      organizations: {
        Row: Row<Organization>;
        Insert: Insert<
          Organization,
          | "id"
          | "logo_url"
          | "email"
          | "phone"
          | "address"
          | "website"
          | "business_type"
          | "company_size"
          | "description"
          | "created_at"
        >;
        Update: Update<Organization>;
      };
      organization_members: {
        Row: Row<OrganizationMember>;
        Insert: Insert<OrganizationMember, "id" | "role" | "access" | "team_id" | "own_access" | "created_at">;
        Update: Update<OrganizationMember>;
      };
      teams: {
        Row: Row<Team>;
        Insert: Insert<Team, "id" | "access" | "created_at">;
        Update: Update<Team>;
      };
      invitations: {
        Row: Row<Invitation>;
        Insert: Insert<Invitation, "id" | "role" | "access" | "team_id" | "own_access" | "token" | "status" | "created_at" | "expires_at">;
        Update: Update<Invitation>;
      };
      api_keys: {
        Row: Row<ApiKey>;
        Insert: Insert<ApiKey, "client_id" | "id" | "can_write" | "created_by" | "created_at" | "last_used_at">;
        Update: Update<ApiKey>;
      };
      projects: {
        Row: Row<Project>;
        Insert: Insert<Project, "id" | "parent_id" | "description" | "color" | "icon" | "visibility" | "archived" | "archived_at" | "created_at">;
        Update: Update<Project>;
      };
      project_members: {
        Row: Row<ProjectMember>;
        Insert: Insert<ProjectMember, "added_by" | "created_at">;
        Update: Update<ProjectMember>;
      };
      task_statuses: {
        Row: Row<TaskStatus>;
        Insert: Insert<TaskStatus, "id" | "color" | "position" | "category">;
        Update: Update<TaskStatus>;
      };
      labels: {
        Row: Row<Label>;
        Insert: Insert<Label, "id" | "color">;
        Update: Update<Label>;
      };
      tasks: {
        Row: Row<Task>;
        Insert: Insert<
          Task,
          | "id"
          | "status_id"
          | "parent_id"
          | "description"
          | "type"
          | "priority"
          | "assignee_id"
          | "start_date"
          | "due_date"
          | "estimate_minutes"
          | "position"
          | "archived_at"
          | "created_at"
          | "updated_at"
        >;
        Update: Update<Task>;
      };
      task_assignees: {
        Row: Row<TaskAssignee>;
        Insert: Insert<TaskAssignee, "assigned_at">;
        Update: Update<TaskAssignee>;
      };
      task_followers: {
        Row: Row<TaskFollower>;
        Insert: Insert<TaskFollower, "user_id" | "created_at">;
        Update: Update<TaskFollower>;
      };
      task_labels: {
        Row: Row<TaskLabel>;
        Insert: Insert<TaskLabel>;
        Update: Update<TaskLabel>;
      };
      comments: {
        Row: Row<Comment>;
        Insert: Insert<Comment, "id" | "created_at">;
        Update: Update<Comment>;
      };
      attachments: {
        Row: Row<Attachment>;
        Insert: Insert<Attachment, "id" | "created_at">;
        Update: Update<Attachment>;
      };
      activity_log: {
        Row: Row<ActivityLog>;
        Insert: Insert<ActivityLog, "id" | "task_id" | "actor_id" | "meta" | "created_at">;
        Update: Update<ActivityLog>;
      };
      notifications: {
        Row: Row<Notification>;
        Insert: Insert<
          Notification,
          "id" | "actor_id" | "task_id" | "comment_id" | "company_id" | "contact_id" | "deal_id" | "body" | "read" | "created_at"
        >;
        Update: Update<Notification>;
      };
      saved_views: {
        Row: Row<SavedView>;
        Insert: Insert<SavedView, "id" | "config" | "shared" | "created_at">;
        Update: Update<SavedView>;
      };
      checklist_items: {
        Row: Row<ChecklistItem>;
        Insert: Insert<ChecklistItem, "id" | "done" | "position" | "created_at">;
        Update: Update<ChecklistItem>;
      };
      task_dependencies: {
        Row: Row<TaskDependency>;
        Insert: Insert<TaskDependency, "created_at">;
        Update: Update<TaskDependency>;
      };
      time_entries: {
        Row: Row<TimeEntry>;
        Insert: Insert<TimeEntry, "id" | "user_id" | "started_at" | "ended_at" | "note" | "created_at">;
        Update: Update<TimeEntry>;
      };
      custom_fields: {
        Row: Row<CustomField>;
        Insert: Insert<CustomField, "id" | "project_id" | "options" | "position" | "created_at">;
        Update: Update<CustomField>;
      };
      custom_field_values: {
        Row: Row<CustomFieldValue>;
        Insert: Insert<CustomFieldValue>;
        Update: Update<CustomFieldValue>;
      };
      task_templates: {
        Row: Row<TaskTemplate>;
        Insert: Insert<TaskTemplate, "id" | "project_id" | "has_dates" | "created_by" | "created_at">;
        Update: Update<TaskTemplate>;
      };
      task_recurrences: {
        Row: Row<TaskRecurrence>;
        Insert: Insert<
          TaskRecurrence,
          "every" | "weekdays" | "from_completion" | "until" | "month_day"
        >;
        Update: Update<TaskRecurrence>;
      };
      sprints: {
        Row: Row<Sprint>;
        Insert: Insert<Sprint, "id" | "goal" | "completed_at" | "result" | "created_by" | "created_at">;
        Update: Update<Sprint>;
      };
      goals: {
        Row: Row<Goal>;
        Insert: Insert<Goal, "id" | "description" | "owner_id" | "start_date" | "due_date" | "archived_at" | "created_by" | "created_at">;
        Update: Update<Goal>;
      };
      goal_targets: {
        Row: Row<GoalTarget>;
        Insert: Insert<GoalTarget, "id" | "unit" | "start_value" | "target_value" | "current_value" | "project_id" | "sprint_id" | "created_at">;
        Update: Update<GoalTarget>;
      };
      goal_updates: {
        Row: Row<GoalUpdate>;
        Insert: Insert<GoalUpdate, "id" | "target_id" | "user_id" | "old_value" | "new_value" | "created_at">;
        Update: Update<GoalUpdate>;
      };
      work_capacity: {
        Row: Row<WorkCapacity>;
        Insert: Insert<WorkCapacity, never>;
        Update: Update<WorkCapacity>;
      };
      automations: {
        Row: Row<Automation>;
        Insert: Insert<
          Automation,
          "id" | "project_id" | "enabled" | "conditions" | "actions" | "run_count" | "last_run_at" | "created_by" | "created_at"
        >;
        Update: Update<Automation>;
      };
      automation_runs: {
        Row: Row<AutomationRun>;
        Insert: Insert<
          AutomationRun,
          "id" | "automation_id" | "task_id" | "event_id" | "event" | "result" | "error" | "created_at"
        >;
        Update: Update<AutomationRun>;
      };
    }> & AddRelationships<CrmTables> & AddRelationships<FormTables> & AddRelationships<DocTables> & AddRelationships<DesignTables> & AddRelationships<ChatTables> & SupportTables;
    Views: AddRelationships<{ task_extras: { Row: Row<TaskExtras> } }>;
    Functions: {
      is_org_member: { Args: { p_org: string }; Returns: boolean };
      has_org_role: { Args: { p_org: string; p_roles: string[] }; Returns: boolean };
      accept_invitation: { Args: { p_token: string }; Returns: string };
      create_organization: {
        Args: { p_name: string; p_slug: string };
        Returns: Organization;
      };
      oauth_register: { Args: { p_name: string; p_redirects: string[] }; Returns: string };
      oauth_client_name: { Args: { p_client: string; p_redirect: string }; Returns: string | null };
      oauth_allow: {
        Args: { p_client: string; p_redirect: string; p_challenge: string; p_org: string; p_write: boolean; p_code_hash: string };
        Returns: undefined;
      };
      oauth_allow_many: {
        Args: { p_client: string; p_redirect: string; p_challenge: string; p_orgs: string[]; p_write_orgs: string[]; p_code_hash: string };
        Returns: undefined;
      };
      oauth_used: { Args: Record<string, never>; Returns: undefined };
      oauth_exchange: {
        Args: { p_code_hash: string; p_client: string; p_redirect: string; p_verifier: string; p_access: string; p_refresh: string };
        Returns: { can_write: boolean }[];
      };
      oauth_refresh: {
        Args: { p_hash: string; p_client: string; p_access: string; p_refresh: string };
        Returns: { can_write: boolean }[];
      };
      oauth_resolve: {
        Args: { p_hash: string };
        // The workspace's slug and name came with migration 0074.
        Returns: { key_id: string; org_id: string; user_id: string; can_write: boolean; org_slug?: string; org_name?: string; levels?: Record<AccessModule, 0 | 1 | 2> }[];
      };
      oauth_revoke: { Args: { p_hash: string }; Returns: undefined };
      resolve_api_key: {
        Args: { p_hash: string };
        // The levels came with migration 0075.
        Returns: { key_id: string; org_id: string; user_id: string; can_write: boolean; levels?: Record<AccessModule, 0 | 1 | 2> }[];
      };
      task_email_recipients: {
        Args: { p_tasks: string[]; p_also?: string[] };
        Returns: ({ task_id: string; user_id: string; email: string; reason: string } & EmailChoices)[];
      };
      crm_email_recipients: {
        Args: { p_org: string; p_users: string[] };
        Returns: ({ user_id: string; email: string } & EmailChoices)[];
      };
      start_timer: { Args: { p_task: string }; Returns: string };
      workspace_report: {
        Args: {
          p_org: string;
          p_from: string;
          p_to: string;
          p_zone: string;
          p_project: string | null;
          p_person: string | null;
        };
        Returns: Report;
      };
      update_goal_target: {
        Args: { p_target: string; p_value: number; p_note: string | null };
        Returns: undefined;
      };
      goal_task_counts: {
        Args: { p_org: string };
        Returns: { target_id: string; done: number; total: number }[];
      };
      complete_sprint: { Args: { p_sprint: string; p_next: string | null }; Returns: number };
      planning_tasks: { Args: { p_org: string; p_sprint: string | null }; Returns: PlanTask[] };
      sprint_totals: {
        Args: { p_org: string };
        Returns: ({ sprint_id: string } & SprintCounts)[];
      };
      claim_repeats: { Args: { p_tasks: string[] }; Returns: string[] };
      save_task_template: {
        Args: { p_task: string; p_name: string; p_everywhere: boolean };
        Returns: string;
      };
      create_task_from_template: {
        Args: {
          p_template: string;
          p_project: string;
          p_status: string | null;
          p_title?: string | null;
          p_start?: string | null;
        };
        Returns: string;
      };
      apply_automation_action: {
        Args: { p_org: string; p_task: string; p_actor: string; p_action: unknown };
        Returns: undefined;
      };
    } & CrmFunctions & FormFunctions & DocFunctions & DesignFunctions & ChatFunctions & PushFunctions & SupportFunctions;
    Enums: {
      org_role: OrgRole;
      task_priority: TaskPriority;
      invite_status: InviteStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
