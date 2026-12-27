"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, Loader2, Lock, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useShell } from "@/components/app/shell-context";
import { DocIcon } from "@/components/docs/doc-icon";
import { Empty } from "@/components/forms/forms-list";
import { changeDoc, createDoc, docKeys, fetchDocs, fetchPeople, type DocRow } from "@/lib/docs/api";
import { docTitle } from "@/lib/docs/types";
import { displayName, relativeTime } from "@/lib/format";
import { canManageMembers, canWrite } from "@/lib/rbac";
import { cn } from "@/lib/utils";

const TABS = [
  ["all", "All"],
  ["mine", "Made by me"],
  ["trash", "Trash"],
] as const;

/** All documents, or one project's. */
export function DocsList({ projectId }: { projectId?: string }) {
  const { activeOrg, activeSlug, role, projects, currentUserId } = useShell();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("all");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<DocRow | null>(null);
  const { data, isLoading, isError } = useQuery({
    queryKey: docKeys.list(activeOrg.id),
    queryFn: () => fetchDocs(activeOrg.id),
    refetchOnMount: "always",
  });
  const { data: people = [] } = useQuery({
    queryKey: ["people", activeOrg.id],
    queryFn: () => fetchPeople(activeOrg.id),
    staleTime: 60_000,
  });
  const writable = canWrite(role);
  const refresh = () => queryClient.invalidateQueries({ queryKey: docKeys.list(activeOrg.id) });

  const all = data ?? [];
  const byId = new Map(all.map((d) => [d.id, d]));
  const q = search.trim().toLowerCase();
  const rows = all.filter((d) => {
    if (projectId && d.project_id !== projectId) return false;
    if (tab === "trash") {
      // Pages that went in with their document aren't listed apart.
      if (!d.archived_at || (d.parent_id && byId.get(d.parent_id)?.archived_at)) return false;
    } else if (d.archived_at) return false;
    if (tab === "mine" && d.created_by !== currentUserId) return false;
    if (q) return `${d.title} ${d.excerpt}`.toLowerCase().includes(q);
    return tab === "trash" || !d.root_id;
  });

  async function create() {
    setCreating(true);
    const res = await createDoc({ orgId: activeOrg.id, projectId });
    setCreating(false);
    if ("error" in res) return void toast.error(res.error);
    void refresh();
    router.push(`/${activeSlug}/docs/${res.id}`);
  }
  async function act(change: Promise<string | null>) {
    const error = await change;
    if (error) toast.error(error);
    void refresh();
  }
  const mayDelete = (d: DocRow) =>
    canManageMembers(role) || (d.root_id ? byId.get(d.root_id)?.created_by : d.created_by) === currentUserId;

  const newDoc = writable && (
    <Button onClick={create} disabled={creating}>
      {creating ? <Loader2 className="animate-spin" /> : <Plus />} New doc
    </Button>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            {!projectId && <h1 className="text-xl font-semibold tracking-[-0.025em]">Docs</h1>}
            <p className="text-sm text-muted-foreground">Write together: guides, notes and plans, with pages inside.</p>
          </div>
          {data && newDoc}
        </div>

        {data && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex rounded-lg bg-secondary p-0.5 text-[13px] font-medium">
              {TABS.map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tab === id}
                  onClick={() => setTab(id)}
                  className={cn(
                    "rounded-md px-3 py-1 transition",
                    tab === id ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="relative ml-auto w-full sm:w-64">
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Find a doc"
                placeholder="Find a doc"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-card pl-8"
              />
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
        ) : isError ? (
          <Empty title="Couldn't load the docs" text="Check your connection and reload the page." />
        ) : data === null ? (
          <Empty
            title="Docs aren't switched on yet"
            text="The database update for them (0041_docs.sql) still has to be applied."
          />
        ) : rows.length === 0 ? (
          <Empty
            title={q ? "Nothing found" : tab === "trash" ? "The trash is empty" : "No docs yet"}
            text={
              q
                ? "Try other words. This looks at titles and the start of each text."
                : tab === "trash"
                  ? "Docs you move to the trash can be restored from here."
                  : "Keep what the team needs to know in one place, next to the work."
            }
          >
            {!q && tab !== "trash" && newDoc}
          </Empty>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {rows.map((d) => {
              const root = d.root_id ? byId.get(d.root_id) : d;
              const project = projects.find((p) => p.id === d.project_id);
              return (
                <li key={d.id} className="relative flex items-center gap-3 px-4 py-3 transition first:rounded-t-xl last:rounded-b-xl hover:bg-muted/50">
                  <DocIcon icon={d.icon} className="size-6 text-xl" />
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/${activeSlug}/docs/${d.id}`}
                      className="block truncate text-sm font-medium after:absolute after:inset-0"
                    >
                      {docTitle(d)}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      {d.root_id && root ? `In ${docTitle(root)}` : d.excerpt || "Empty"}
                    </p>
                  </div>
                  {project && !projectId && (
                    <span className="max-w-40 truncate rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground max-sm:hidden">
                      {project.name}
                    </span>
                  )}
                  {root?.public_token && (
                    <span title="Has a public link">
                      <Globe className="size-4 text-muted-foreground" aria-label="Has a public link" />
                    </span>
                  )}
                  {root?.audience === "private" && (
                    <span title="Private">
                      <Lock className="size-4 text-muted-foreground" aria-label="Private" />
                    </span>
                  )}
                  <span className="shrink-0 text-right text-xs text-muted-foreground max-sm:hidden">
                    {relativeTime(d.updated_at)}
                    <br />
                    {displayName(people.find((p) => p.id === d.updated_by))}
                  </span>
                  {tab === "trash" && (
                    <span className="relative z-10 flex gap-1">
                      {(mayDelete(d) || (d.root_id && writable)) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => act(changeDoc("archive_doc", { p_doc: d.id, p_archive: false }))}
                        >
                          <RotateCcw /> Restore
                        </Button>
                      )}
                      {mayDelete(d) && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Delete ${docTitle(d)} forever`}
                          title="Delete forever"
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => setDeleting(d)}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleting && docTitle(deleting)}” forever?</AlertDialogTitle>
            <AlertDialogDescription>
              Its pages, comments and versions go too. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleting && act(changeDoc("delete_doc", { p_doc: deleting.id }))}
            >
              Delete forever
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
