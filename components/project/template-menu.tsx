"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Globe, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProject } from "@/components/project/project-context";
import { createFromTemplate, deleteTemplate } from "@/lib/actions/power";
import { todayKey } from "@/lib/dates";
import { fetchStatuses, fetchTemplates, qk, type TemplateSummary } from "@/lib/queries";
import { canConfigureOrg } from "@/lib/rbac";
import { openStatusId } from "@/lib/status";

/** Arrow beside "New task": start from a template. Hidden while there are none. */
export function TemplateMenu() {
  const { orgId, projectId } = useProject();
  const [picked, setPicked] = useState<TemplateSummary | null>(null);
  const { data: templates } = useQuery({
    queryKey: qk.templates(projectId),
    queryFn: () => fetchTemplates(orgId, projectId),
  });
  return (
    <>
      {templates && templates.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              className="size-7"
              aria-label="New task from template"
              title="New task from template"
            >
              <ChevronDown className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-80 w-60">
            <DropdownMenuLabel>Start from a template</DropdownMenuLabel>
            {templates.map((t) => (
              <DropdownMenuItem key={t.id} onSelect={() => setPicked(t)}>
                <span className="grow truncate">{t.name}</span>
                {t.project_id === null && (
                  <Globe aria-label="In every project" className="size-3.5 text-muted-foreground" />
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {picked && <FromTemplate template={picked} onClose={() => setPicked(null)} />}
    </>
  );
}

function FromTemplate({ template, onClose }: { template: TemplateSummary; onClose: () => void }) {
  const { orgId, projectId, role, currentUserId, setOpenTaskId } = useProject();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<string>();
  const [start, setStart] = useState(() => todayKey());
  const [pending, setPending] = useState(false);
  const { data: statuses = [] } = useQuery({
    queryKey: qk.statuses(projectId),
    queryFn: () => fetchStatuses(projectId),
  });
  const statusId = status ?? openStatusId(statuses) ?? undefined;
  const mayDelete = template.created_by === currentUserId || canConfigureOrg(role);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const res = await createFromTemplate({
      templateId: template.id,
      orgId,
      projectId,
      statusId: statusId ?? null,
      title,
      start: template.has_dates && start ? start : null,
    });
    setPending(false);
    if (res.error !== null) {
      toast.error(res.error);
      return;
    }
    queryClient.invalidateQueries({ queryKey: qk.tasks(projectId) });
    onClose();
    setOpenTaskId(res.id);
  }

  async function remove() {
    setPending(true);
    const res = await deleteTemplate(template.id);
    setPending(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["templates"] });
    toast.success("Template deleted", { description: "Tasks made from it are unaffected." });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={create} className="contents">
          <DialogHeader>
            <DialogTitle>{template.name}</DialogTitle>
            <DialogDescription>New task from this template.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="from-template-title">Title</Label>
              <Input
                id="from-template-title"
                autoFocus
                value={title}
                maxLength={500}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Leave empty to use the template's title"
              />
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={statusId} onValueChange={setStatus}>
                <SelectTrigger aria-label="Status">
                  <SelectValue placeholder="No status" />
                </SelectTrigger>
                <SelectContent>
                  {statuses.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {template.has_dates && (
              <div className="space-y-2">
                <Label htmlFor="from-template-start">First day</Label>
                <Input
                  id="from-template-start"
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  All dates move along with it. Clear it to leave the dates out.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            {mayDelete && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-muted-foreground"
                disabled={pending}
                onClick={remove}
              >
                <Trash2 className="size-4" /> Delete template
              </Button>
            )}
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              Create task
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
