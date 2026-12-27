"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  ClipboardList,
  Copy,
  CopyPlus,
  ExternalLink,
  Folder,
  FolderInput,
  FolderPlus,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useShell } from "@/components/app/shell-context";
import {
  createFolder,
  createForm,
  deleteFolder,
  deleteForm,
  fetchFolders,
  fetchForms,
  formKeys,
  renameFolder,
  updateForm,
  type FormRow,
} from "@/lib/forms/api";
import { startingQuestions, type FormFolder } from "@/lib/forms/types";
import { relativeTime } from "@/lib/format";
import { canManageMembers, canWrite } from "@/lib/rbac";
import { cn } from "@/lib/utils";

export const formUrl = (token: string) => `${window.location.origin}/f/${token}`;

export async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("Couldn't copy it.");
  }
}

/** All forms, or one project's. */
export function FormsList({ projectId }: { projectId?: string }) {
  const { activeOrg, activeSlug, role, currentUserId } = useShell();
  const inFolder = useSearchParams().get("folder");
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const writable = canWrite(role);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<FormRow | null>(null);
  const { data, isLoading, isError } = useQuery({
    queryKey: formKeys.list(activeOrg.id),
    queryFn: () => fetchForms(activeOrg.id),
  });
  const { data: folders = [] } = useQuery({
    queryKey: formKeys.folders(activeOrg.id),
    queryFn: () => fetchFolders(activeOrg.id),
    enabled: writable,
  });
  // The open folder is in the address, so Back leaves it.
  const folder = folders.find((f) => f.id === inFolder) ?? null;
  // `form` is the one to move into a new folder.
  const [naming, setNaming] = useState<{ folder?: FormFolder; form?: FormRow } | null>(null);
  const [removing, setRemoving] = useState<FormFolder | null>(null);

  const here = data?.filter((f) => !projectId || f.project_id === projectId) ?? [];
  const known = (f: FormRow) => folders.some((x) => x.id === f.folder_id);
  const forms = here.filter((f) => (folder ? f.folder_id === folder.id : !known(f)));
  const countIn = (id: string) => here.filter((f) => f.folder_id === id).length;
  // In a project: folders with a form of that project, and those with none that can be seen.
  const shownFolders = folder
    ? []
    : folders.filter((x) => !projectId || countIn(x.id) > 0 || !data?.some((f) => f.folder_id === x.id));
  const href = (f: { id: string; project_id: string }) =>
    `/${activeSlug}/projects/${f.project_id}/forms/${f.id}`;
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: formKeys.list(activeOrg.id) }),
      queryClient.invalidateQueries({ queryKey: formKeys.folders(activeOrg.id) }),
    ]);

  async function move(f: FormRow, folderId: string | null) {
    const error = await updateForm(f.id, { folder_id: folderId });
    if (error) return void toast.error(error);
    await refresh();
    toast.success(folderId ? "Moved" : "Taken out of the folder");
  }

  async function duplicate(f: FormRow) {
    const res = await createForm({
      org_id: f.org_id,
      project_id: f.project_id,
      title: `${f.title} (copy)`.slice(0, 200),
      description: f.description,
      questions: f.questions,
      button: f.button,
      thanks: f.thanks,
      status_id: f.status_id,
      priority: f.priority,
      assignee_ids: f.assignee_ids,
      audience: f.audience,
      folder_id: f.folder_id,
      access: f.access,
      access_role: f.access_role,
    });
    if ("error" in res) return void toast.error(res.error);
    void refresh();
    router.push(href({ id: res.id, project_id: f.project_id }));
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            {!projectId && <h1 className="text-xl font-semibold tracking-[-0.025em]">Forms</h1>}
            <p className="text-sm text-muted-foreground">
              Share a link; every answer becomes a task{projectId ? " in this project" : ""}.
            </p>
          </div>
          {writable && data && (
            <div className="flex shrink-0 flex-wrap justify-end gap-2">
              {!folder && (
                <Button variant="outline" onClick={() => setNaming({})}>
                  <FolderPlus /> New folder
                </Button>
              )}
              <Button onClick={() => setCreating(true)}>
                <Plus /> New form
              </Button>
            </div>
          )}
        </div>

        {folder && (
          <nav aria-label="Folder" className="flex items-center gap-1.5 text-sm">
            <Link href={pathname} className="text-muted-foreground hover:text-foreground">
              All forms
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground" />
            <Folder className="size-4 text-primary" />
            <span className="font-semibold">{folder.name}</span>
          </nav>
        )}
        {shownFolders.length > 0 && (
          <ul aria-label="Folders" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shownFolders.map((x) => (
              <li
                key={x.id}
                className="relative flex items-center gap-3 rounded-xl border bg-card py-2.5 pl-4 pr-2 transition hover:border-border-strong hover:shadow-sm"
              >
                <Folder className="size-5 shrink-0 text-primary" />
                <Link
                  href={`${pathname}?folder=${x.id}`}
                  className="min-w-0 flex-1 truncate text-sm font-semibold after:absolute after:inset-0"
                >
                  {x.name}
                </Link>
                <span className="text-xs text-muted-foreground" title="Forms in this folder">
                  {countIn(x.id)}
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="relative z-10" aria-label={`More for ${x.name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setNaming({ folder: x })}>
                      <Pencil /> Rename
                    </DropdownMenuItem>
                    {(x.created_by === currentUserId || canManageMembers(role)) && (
                      <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(x)}>
                        <Trash2 /> Delete folder
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        )}

        {isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-36 rounded-xl" />
            ))}
          </div>
        ) : isError ? (
          <Empty title="Couldn't load the forms" text="Check your connection and reload the page." />
        ) : data === null ? (
          <Empty
            title="Forms aren't switched on yet"
            text="The database update for them (0042_form_sharing.sql) still has to be applied."
          />
        ) : forms.length === 0 && shownFolders.length > 0 ? null : forms.length === 0 ? (
          <Empty
            title={folder ? "This folder is empty" : "No forms yet"}
            text={
              folder
                ? "Make a form here, or move one in from its menu."
                : "Collect requests, bug reports or bookings without giving anyone an account."
            }
          >
            {writable && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> New form
              </Button>
            )}
          </Empty>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {forms.map((f) => (
              <li
                key={f.id}
                className="group relative flex flex-col gap-3 rounded-xl border bg-card p-4 transition hover:border-border-strong hover:shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <ClipboardList className="size-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link href={href(f)} className="line-clamp-2 font-semibold after:absolute after:inset-0">
                      {f.title}
                    </Link>
                    {!projectId && (
                      <p className="truncate text-xs text-muted-foreground">{f.project?.name}</p>
                    )}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="relative z-10 -mr-1.5 -mt-1"
                        aria-label={`More for ${f.title}`}
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem onSelect={() => copyText(formUrl(f.token), "Link copied")}>
                        <Copy /> Copy link
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => window.open(formUrl(f.token), "_blank", "noopener")}>
                        <ExternalLink /> Open form
                      </DropdownMenuItem>
                      {writable && (
                        <DropdownMenuItem onSelect={() => duplicate(f)}>
                          <CopyPlus /> Duplicate
                        </DropdownMenuItem>
                      )}
                      {f.my_role >= 2 && (
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>
                            <FolderInput /> Move to folder
                          </DropdownMenuSubTrigger>
                          <DropdownMenuSubContent className="max-h-72 max-w-60 overflow-y-auto">
                            {folders
                              .filter((x) => x.id !== f.folder_id)
                              .map((x) => (
                                <DropdownMenuItem key={x.id} onSelect={() => move(f, x.id)}>
                                  <Folder /> <span className="truncate">{x.name}</span>
                                </DropdownMenuItem>
                              ))}
                            {f.folder_id && (
                              <DropdownMenuItem onSelect={() => move(f, null)}>No folder</DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={() => setNaming({ form: f })}>
                              <FolderPlus /> New folder
                            </DropdownMenuItem>
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      )}
                      {f.my_role >= 3 && (
                        <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(f)}>
                          <Trash2 /> Delete
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="mt-auto flex items-center gap-2 text-xs text-muted-foreground">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 font-medium",
                      f.open ? "bg-success-muted text-success" : "bg-secondary",
                    )}
                  >
                    {f.open ? "Open" : "Closed"}
                  </span>
                  {f.answers} {f.answers === 1 ? "response" : "responses"}
                  {f.access === "private" && (
                    <span title="Only people it's shared with can open it">
                      <Lock className="size-3.5" aria-label="Private" />
                    </span>
                  )}
                  <span className="ml-auto">{relativeTime(f.updated_at)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {creating && (
        <NewForm
          projectId={projectId}
          folderId={folder?.id ?? null}
          onClose={() => setCreating(false)}
          onCreated={(f) => {
            void refresh();
            router.push(href(f));
          }}
        />
      )}
      {naming && (
        <NameFolder
          folder={naming.folder}
          onClose={() => setNaming(null)}
          onSaved={async (id) => {
            if (naming.form) await move(naming.form, id);
            else await refresh();
          }}
        />
      )}
      <AlertDialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the folder “{removing?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>The forms in it stay, outside any folder.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                const error = removing && (await deleteFolder(removing.id));
                if (error) toast.error(error);
                void refresh();
              }}
            >
              Delete folder
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Its link stops working and its list of responses is deleted. Tasks made from it stay. This
              can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={async () => {
                const error = deleting && (await deleteForm(deleting.id));
                if (error) toast.error(error);
                void refresh();
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function Empty({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-16 text-center">
      <p className="font-semibold">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
      {children && <div className="mt-2">{children}</div>}
    </div>
  );
}

function NameFolder({
  folder,
  onClose,
  onSaved,
}: {
  /** The one to rename; none makes a new one. */
  folder?: FormFolder;
  onClose: () => void;
  onSaved: (id: string) => Promise<void>;
}) {
  const { activeOrg } = useShell();
  const [name, setName] = useState(folder?.name ?? "");
  const [pending, setPending] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const error = folder ? await renameFolder(folder.id, name.trim()) : null;
    const res = folder ? (error ? { error } : { id: folder.id }) : await createFolder(activeOrg.id, name.trim());
    if ("error" in res) {
      setPending(false);
      return void toast.error(res.error);
    }
    await onSaved(res.id);
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="contents">
          <DialogHeader>
            <DialogTitle>{folder ? "Rename folder" : "New folder"}</DialogTitle>
            <DialogDescription>
              The team sees the folder&apos;s name. Who can open the forms in it is set on each form.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            aria-label="Folder name"
            value={name}
            maxLength={80}
            placeholder="e.g. Customer requests"
            onChange={(e) => setName(e.target.value)}
          />
          <DialogFooter>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending && <Loader2 className="animate-spin" />}
              {folder ? "Rename" : "Make folder"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NewForm({
  projectId,
  folderId,
  onClose,
  onCreated,
}: {
  projectId?: string;
  folderId: string | null;
  onClose: () => void;
  onCreated: (form: { id: string; project_id: string }) => void;
}) {
  const { activeOrg, projects } = useShell();
  const [title, setTitle] = useState("");
  const [project, setProject] = useState(projectId ?? projects[0]?.id ?? "");
  const [pending, setPending] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    const res = await createForm({
      org_id: activeOrg.id,
      project_id: project,
      title: title.trim(),
      folder_id: folderId,
      questions: startingQuestions(),
    });
    setPending(false);
    if ("error" in res) return void toast.error(res.error);
    onClose();
    onCreated({ id: res.id, project_id: project });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={create} className="contents">
          <DialogHeader>
            <DialogTitle>New form</DialogTitle>
            <DialogDescription>You can change everything afterwards.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="form-title">Title</Label>
              <Input
                id="form-title"
                autoFocus
                value={title}
                maxLength={200}
                placeholder="e.g. Repair request"
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            {!projectId && (
              <div className="space-y-2">
                <Label>Answers become tasks in</Label>
                <Select value={project} onValueChange={setProject}>
                  <SelectTrigger aria-label="Project" className="w-full">
                    <SelectValue placeholder="Make a project first" />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending || !title.trim() || !project}>
              {pending && <Loader2 className="animate-spin" />}
              Create form
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
