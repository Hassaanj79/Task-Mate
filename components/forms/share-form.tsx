"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Code2, ExternalLink, Link2, Lock, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Person } from "@/components/docs/share-doc";
import { copyText, formUrl } from "@/components/forms/forms-list";
import { useProject } from "@/components/project/project-context";
import { fetchFormMembers, formKeys, setFormAccess, shareForm } from "@/lib/forms/api";
import type { Form, FormAccess, FormRole } from "@/lib/forms/types";
import { displayName } from "@/lib/format";

const ROLES: [FormRole, string][] = [
  ["view", "Can view"],
  ["edit", "Can edit"],
];

/** The link for people to fill the form in, and who on the team can open it here. */
export function ShareForm({
  form,
  myRole,
  onChange,
}: {
  form: Form;
  myRole: FormAccess;
  onChange: (patch: Partial<Form>) => void;
}) {
  const { orgId, projectName, members: people } = useProject();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const { data: members = [] } = useQuery({
    queryKey: formKeys.members(form.id),
    queryFn: () => fetchFormMembers(form.id),
    enabled: open,
  });
  const full = myRole >= 3;
  const url = open ? formUrl(form.token) : "";
  const person = (id: string | null) => people.find((p) => p.id === id);
  const listed = new Set([form.created_by, ...members.map((m) => m.user_id)]);

  async function setAccess(access: Form["access"], access_role: FormRole) {
    const error = await setFormAccess(form.id, access, access_role);
    if (error) return void toast.error(error);
    onChange({ access, access_role });
    void queryClient.invalidateQueries({ queryKey: formKeys.list(orgId) });
  }
  async function share(userId: string, role: FormRole | null) {
    const error = await shareForm(form.id, userId, role);
    if (error) toast.error(error);
    void queryClient.invalidateQueries({ queryKey: formKeys.members(form.id) });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>
        <Share2 /> Share
      </Button>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share “{form.title}”</DialogTitle>
          <DialogDescription>Send it to people to fill in, or let the team work on it.</DialogDescription>
        </DialogHeader>

        <section className="space-y-2 rounded-xl border p-3">
          <h3 className="text-sm font-semibold">Link to fill it in</h3>
          <p className="text-xs text-muted-foreground">
            {form.audience === "link"
              ? "Anyone with the link can fill it in. No account needed."
              : "Only members of this workspace can fill it in, signed in."}
            {!form.open && " It's closed right now."}
          </p>
          <Input readOnly value={url} aria-label="Link to the form" onFocus={(e) => e.target.select()} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => copyText(url, "Link copied")}>
              <Link2 /> Copy link
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={url} target="_blank" rel="noopener">
                <ExternalLink /> Open
              </a>
            </Button>
            {form.audience === "link" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  copyText(
                    `<iframe src="${url}" width="100%" height="800" style="border:0" title="${form.title.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`)}"></iframe>`,
                    "Code copied. Paste it into your website.",
                  )
                }
              >
                <Code2 /> Copy website code
              </Button>
            )}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Team access</h3>
          <p className="text-xs text-muted-foreground">
            Who can open this form and its responses here.
            {!full && " Only its maker and workspace admins can change this."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Select
              value={form.access}
              disabled={!full}
              onValueChange={(v) => setAccess(v as Form["access"], form.access_role)}
            >
              <SelectTrigger aria-label="Who can open it" className="min-w-0 flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="project">Everyone in {projectName}</SelectItem>
                <SelectItem value="private">Only the people below</SelectItem>
              </SelectContent>
            </Select>
            {form.access === "project" && (
              <Select value={form.access_role} disabled={!full} onValueChange={(v) => setAccess("project", v as FormRole)}>
                <SelectTrigger aria-label="What they can do" className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map(([value, name]) => (
                    <SelectItem key={value} value={value}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Lock className="mt-0.5 size-3 shrink-0" />
            {form.access === "private"
              ? `Workspace admins can always open it, and viewers can only view. The tasks it makes are still seen by everyone in ${projectName}.`
              : "Viewers can only view."}
          </p>

          <div className="flex items-center justify-between pt-2">
            <h4 className="text-sm font-medium">People</h4>
            {full && (
              <Popover open={adding} onOpenChange={setAdding}>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="outline">
                    Add people
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="p-0">
                  <Command>
                    <CommandInput placeholder="Find someone…" />
                    <CommandList>
                      <CommandEmpty>No one found.</CommandEmpty>
                      {people.map((p) => (
                        <CommandItem
                          key={p.id}
                          value={`${displayName(p)} ${p.email ?? ""} ${p.id}`}
                          disabled={listed.has(p.id)}
                          onSelect={() => share(p.id, "edit")}
                        >
                          <Person person={p} size="size-6" />
                          <span className="truncate">{displayName(p)}</span>
                          {listed.has(p.id) && <Check className="ml-auto" />}
                        </CommandItem>
                      ))}
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            )}
          </div>
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {form.created_by && (
              <li className="flex h-10 items-center gap-2.5 text-sm">
                <Person person={person(form.created_by)} />
                <span className="min-w-0 flex-1 truncate">{displayName(person(form.created_by))}</span>
                <span className="pr-3 text-muted-foreground">Made it</span>
              </li>
            )}
            {members.map((m) => (
              <li key={m.user_id} className="flex h-10 items-center gap-2.5 text-sm">
                <Person person={person(m.user_id)} />
                <span className="min-w-0 flex-1 truncate">{displayName(person(m.user_id))}</span>
                <Select
                  value={m.role}
                  disabled={!full}
                  onValueChange={(v) => share(m.user_id, v === "remove" ? null : (v as FormRole))}
                >
                  <SelectTrigger size="sm" aria-label={`What ${displayName(person(m.user_id))} can do`} className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map(([value, name]) => (
                      <SelectItem key={value} value={value}>
                        {name}
                      </SelectItem>
                    ))}
                    <SelectItem value="remove">Remove</SelectItem>
                  </SelectContent>
                </Select>
              </li>
            ))}
          </ul>
        </section>
      </DialogContent>
    </Dialog>
  );
}
