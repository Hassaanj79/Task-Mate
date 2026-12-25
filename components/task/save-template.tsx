"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyPlus } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useProject } from "@/components/project/project-context";
import { saveTemplate } from "@/lib/actions/power";
import { fetchTemplates, qk } from "@/lib/queries";

export function SaveTemplateButton({ taskId, title }: { taskId: string; title: string }) {
  const { orgId, projectId } = useProject();
  const queryClient = useQueryClient();
  const { data: templates } = useQuery({
    queryKey: qk.templates(projectId),
    queryFn: () => fetchTemplates(orgId, projectId),
  });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const [pending, setPending] = useState(false);
  if (!templates) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const res = await saveTemplate(taskId, name, everywhere);
    setPending(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setOpen(false);
    toast.success("Template saved", { description: "Pick it when you add a new task." });
    queryClient.invalidateQueries({ queryKey: ["templates"] });
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-8"
        title="Save as template"
        aria-label="Save as template"
        onClick={() => {
          setName(title.slice(0, 80));
          setOpen(true);
        }}
      >
        <CopyPlus className="size-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={save} className="contents">
            <DialogHeader>
              <DialogTitle>Save as template</DialogTitle>
              <DialogDescription>
                Keeps the description, checklist, subtasks, people, types, fields and dates.
                Comments, files and tracked time stay behind.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="template-name">Name</Label>
                <Input
                  id="template-name"
                  autoFocus
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="template-everywhere" className="font-normal">
                  Offer it in every project
                </Label>
                <Switch
                  id="template-everywhere"
                  checked={everywhere}
                  onCheckedChange={setEverywhere}
                />
              </div>
              {everywhere && (
                <p className="text-xs text-muted-foreground">
                  Everyone in the workspace will be able to use it and see its contents.
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="submit" disabled={pending || !name.trim()}>
                Save template
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
