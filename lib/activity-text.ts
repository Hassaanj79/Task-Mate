export const ACTION_TEXT: Record<string, string> = {
  created: "created",
  form_submitted: "used a form to make",
  status_changed: "moved",
  commented: "commented on",
  attached_file: "attached a file to",
  updated_title: "renamed",
  updated_priority: "changed priority of",
  updated_assignee_id: "reassigned",
  assigned: "assigned someone to",
  unassigned: "unassigned someone from",
  updated_start_date: "changed the start date of",
  updated_due_date: "changed the due date of",
  updated_description: "edited",
  updated_status_id: "changed the status of",
  added_type: "added a type to",
  updated_estimate_minutes: "changed the time estimate of",
  updated_sprint_id: "changed the sprint of",
  updated_field: "changed a custom field of",
  updated_recurrence: "changed how often to repeat",
  repeated: "finished and repeated",
  added_dependency: "linked a task to",
  removed_dependency: "unlinked a task from",
  logged_time: "tracked time on",
  removed_type: "removed a type from",
};

export function actionLabel(action: string) {
  return ACTION_TEXT[action] ?? action.replace(/_/g, " ");
}
