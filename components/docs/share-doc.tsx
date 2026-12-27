"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Globe, Link2, Lock, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { copyText } from "@/components/forms/forms-list";
import { changeDoc, docKeys, fetchDocMembers, type DocRow } from "@/lib/docs/api";
import type { DocAudience, DocRole } from "@/lib/docs/types";
import { displayName, initials } from "@/lib/format";
import type { Profile } from "@/lib/database.types";

const ROLES: [DocRole, string][] = [
  ["view", "Can read"],
  ["comment", "Can comment"],
  ["edit", "Can edit"],
];

export function Person({ person, size = "size-7" }: { person: Profile | undefined; size?: string }) {
  return (
    <Avatar className={size} title={displayName(person)}>
      <AvatarImage src={person?.avatar_url ?? undefined} />
      <AvatarFallback person={person?.id} className="text-[10px]">{initials(person?.full_name, person?.email)}</AvatarFallback>
    </Avatar>
  );
}

/** Who can open a document. Its pages go along with it. */
export function ShareDoc({
  doc,
  isPage,
  full,
  projectName,
  people,
  onChanged,
}: {
  /** The document at the top. */
  doc: DocRow;
  isPage: boolean;
  /** Only its maker and the admins change this. */
  full: boolean;
  projectName: string | null;
  people: Profile[];
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const { data: members = [] } = useQuery({
    queryKey: docKeys.members(doc.id),
    queryFn: () => fetchDocMembers(doc.id),
    enabled: open,
  });
  const person = (id: string | null) => people.find((p) => p.id === id);

  async function run(change: Promise<string | null>) {
    const error = await change;
    if (error) toast.error(error);
    await queryClient.invalidateQueries({ queryKey: docKeys.one(doc.id) });
    onChanged();
    return !error;
  }
  const publicUrl = doc.public_token && open ? `${window.location.origin}/d/${doc.public_token}` : "";
  const access = (audience: DocAudience, role: DocRole) =>
    run(changeDoc("set_doc_access", { p_doc: doc.id, p_audience: audience, p_role: role }));
  const listed = new Set([doc.created_by, ...members.map((m) => m.user_id)]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>
        <Share2 /> Share
      </Button>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share “{doc.title || "Untitled"}”</DialogTitle>
          <DialogDescription>
            {isPage ? "This page is shared together with its document. " : "Pages inside are shared too. "}
            {!full && "Only its maker and workspace admins can change this."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Who can open it</h3>
            <div className="flex flex-wrap gap-2">
              <Select
                value={doc.audience}
                disabled={!full}
                onValueChange={(v) => access(v as DocAudience, doc.role)}
              >
                <SelectTrigger aria-label="Who can open it" className="min-w-0 flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="workspace">Everyone in the workspace</SelectItem>
                  {(doc.project_id || doc.audience === "project") && (
                    <SelectItem value="project">People in {projectName ?? "its project"}</SelectItem>
                  )}
                  <SelectItem value="private">Only the people below</SelectItem>
                </SelectContent>
              </Select>
              {doc.audience !== "private" && (
                <Select value={doc.role} disabled={!full} onValueChange={(v) => access(doc.audience, v as DocRole)}>
                  <SelectTrigger aria-label="What they can do" className="w-36">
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
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="size-3 shrink-0" />
              {doc.audience === "private"
                ? "Workspace admins can always open it."
                : "Guests can only read, unless you add them below."}
            </p>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">People</h3>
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
                            onSelect={() => run(changeDoc("share_doc", { p_doc: doc.id, p_user: p.id, p_role: "edit" }))}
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
            <ul className="max-h-56 space-y-1 overflow-y-auto">
              {doc.created_by && (
                <li className="flex h-10 items-center gap-2.5 text-sm">
                  <Person person={person(doc.created_by)} />
                  <span className="min-w-0 flex-1 truncate">{displayName(person(doc.created_by))}</span>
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
                    onValueChange={(v) =>
                      run(
                        changeDoc("share_doc", {
                          p_doc: doc.id,
                          p_user: m.user_id,
                          p_role: v === "remove" ? null : (v as DocRole),
                        }),
                      )
                    }
                  >
                    <SelectTrigger size="sm" aria-label={`What ${displayName(person(m.user_id))} can do`} className="w-36">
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

          <section className="space-y-3 rounded-xl border p-3">
            <label className="flex items-center gap-3">
              <Globe className="size-5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">Public link</span>
                <span className="block text-xs text-muted-foreground">
                  Anyone with the link can read it and its pages, without an account.
                </span>
              </span>
              <Switch
                checked={doc.public_token !== null}
                disabled={!full}
                onCheckedChange={(on) => run(changeDoc("set_doc_public", { p_doc: doc.id, p_on: on }))}
              />
            </label>
            {doc.public_token && (
              <Button size="sm" variant="outline" onClick={() => copyText(publicUrl, "Public link copied")}>
                <Link2 /> Copy public link
              </Button>
            )}
          </section>

          <Button variant="outline" onClick={() => copyText(window.location.href.split("?")[0], "Link copied")}>
            <Link2 /> Copy link for the team
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
