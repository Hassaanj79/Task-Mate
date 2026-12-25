"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookmarkPlus,
  ChevronDown,
  Loader2,
  Lock,
  Pencil,
  Save,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useProject } from "@/components/project/project-context";
import { useView } from "@/components/views/use-project-view";
import { createView, deleteView, updateView } from "@/lib/actions/views";
import { fetchViews, qk } from "@/lib/queries";
import { canConfigureOrg, canWrite } from "@/lib/rbac";
import {
  LAYOUTS,
  sameView,
  viewFromRecord,
  viewToRecord,
  writeView,
  type Layout,
  type ViewConfig,
} from "@/lib/view-config";
import { cn } from "@/lib/utils";
import type { SavedView } from "@/lib/database.types";

function viewHref(base: string, layout: Layout, config: ViewConfig, id: string) {
  const params = writeView(new URLSearchParams(), config);
  params.set("view", id);
  return `${base}/${layout}?${params}`;
}

/** Saved views of the project, shown next to the layout tabs. */
export function SavedViews({ base }: { base: string }) {
  const { orgId, projectId, role, currentUserId } = useProject();
  const queryClient = useQueryClient();
  const router = useRouter();
  const layout = usePathname().split("/").pop() as Layout;
  const activeId = useSearchParams().get("view");
  const [view] = useView();
  const [dialog, setDialog] = useState<"new" | SavedView | null>(null);
  const [pending, start] = useTransition();

  const { data: views } = useQuery({
    queryKey: qk.views(projectId),
    queryFn: () => fetchViews(projectId),
  });
  if (!views) return null;

  const active = views.find((v) => v.id === activeId);
  const changed =
    active !== undefined &&
    (active.layout !== layout || !sameView(viewFromRecord(active.config), view));
  const canEdit = (v: SavedView) =>
    v.created_by === currentUserId || (v.shared && canConfigureOrg(role));
  const reload = () => queryClient.invalidateQueries({ queryKey: qk.views(projectId) });

  function run(action: () => Promise<{ error: string | null }>, message: string) {
    start(async () => {
      const res = await action();
      if (res.error) {
        toast.error(res.error);
        return;
      }
      await reload();
      toast.success(message);
    });
  }

  function remove(v: SavedView) {
    run(async () => {
      const res = await deleteView(v.id);
      if (!res.error && v.id === activeId) {
        const params = new URLSearchParams(window.location.search);
        params.delete("view");
        window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
      }
      return res;
    }, "View deleted");
  }

  return (
    <>
      {views.length > 0 && <span className="mb-1 h-4 w-px shrink-0 bg-border" />}
      {views.map((v) => {
        const on = v.id === activeId;
        return (
          <span
            key={v.id}
            className={cn(
              "flex shrink-0 items-center border-b-2 pb-2 pt-1 text-sm font-medium",
              on
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground",
            )}
          >
            <button
              type="button"
              aria-current={on ? "page" : undefined}
              className="flex items-center gap-1.5 hover:text-foreground"
              onClick={() =>
                router.push(viewHref(base, v.layout, viewFromRecord(v.config), v.id))
              }
            >
              {!v.shared && <Lock className="size-3" aria-label="Private" />}
              <span className="max-w-40 truncate">{v.name}</span>
              {on && changed && (
                <span
                  title="Changed since it was saved"
                  className="size-1.5 rounded-full bg-primary"
                />
              )}
            </button>
            {on && canEdit(v) && (
              // Not modal: closing into the rename dialog would otherwise leave
              // the page unclickable.
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Options for ${v.name}`}
                    className="ml-0.5 rounded p-0.5 hover:bg-accent"
                  >
                    <ChevronDown className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem
                    disabled={!changed || pending}
                    onClick={() =>
                      run(
                        () => updateView(v.id, { layout, config: viewToRecord(view) }),
                        "View updated",
                      )
                    }
                  >
                    <Save className="size-4" /> Save changes to view
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setDialog(v)}>
                    <Pencil className="size-4" /> Rename
                  </DropdownMenuItem>
                  {v.created_by === currentUserId && canWrite(role) && (
                    <DropdownMenuItem
                      onClick={() =>
                        run(
                          () => updateView(v.id, { shared: !v.shared }),
                          v.shared ? "View is now private" : "Shared with the project",
                        )
                      }
                    >
                      {v.shared ? <Lock className="size-4" /> : <Users className="size-4" />}
                      {v.shared ? "Make private" : "Share with project"}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => remove(v)}>
                    <Trash2 className="size-4" /> Delete view
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </span>
        );
      })}

      <button
        type="button"
        onClick={() => setDialog("new")}
        className="flex shrink-0 items-center gap-1.5 border-b-2 border-transparent pb-2 pt-1 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <BookmarkPlus className="size-4" /> Save view
      </button>

      {dialog && (
        <ViewDialog
          existing={dialog === "new" ? null : dialog}
          canShare={canWrite(role)}
          onClose={() => setDialog(null)}
          onSubmit={async (name, shared) => {
            if (dialog !== "new") {
              const res = await updateView(dialog.id, { name });
              if (!res.error) await reload();
              return res.error;
            }
            const res = await createView(orgId, projectId, {
              name,
              shared,
              layout: LAYOUTS.includes(layout) ? layout : "list",
              config: viewToRecord(view),
            });
            if (res.error !== null) return res.error;
            await reload();
            const params = new URLSearchParams(window.location.search);
            params.set("view", res.view.id);
            window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
            return null;
          }}
        />
      )}
    </>
  );
}

function ViewDialog({
  existing,
  canShare,
  onClose,
  onSubmit,
}: {
  existing: SavedView | null;
  canShare: boolean;
  onClose: () => void;
  onSubmit: (name: string, shared: boolean) => Promise<string | null>;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [shared, setShared] = useState(false);
  const [pending, start] = useTransition();

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || pending) return;
            start(async () => {
              const error = await onSubmit(name, shared);
              if (error) toast.error(error);
              else onClose();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{existing ? "Rename view" : "Save view"}</DialogTitle>
            <DialogDescription>
              {existing
                ? "Choose a new name for this view."
                : "Keeps the current layout, filters, grouping and sorting."}
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            aria-label="View name"
            placeholder="e.g. My urgent tasks"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {!existing && canShare && (
            <label className="flex items-center justify-between gap-3 text-sm">
              Share with everyone in this project
              <Switch checked={shared} onCheckedChange={setShared} />
            </label>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
