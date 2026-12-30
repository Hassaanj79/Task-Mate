"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive, Check, Copy, Download, ExternalLink, FilePlus2, LayoutTemplate, Maximize2, Monitor, MoreHorizontal, Pencil,
  RotateCcw, Send, Smartphone, Tablet, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Lines } from "@/components/app/screen-skeleton";
import { useRole, useShell } from "@/components/app/shell-context";
import { DesignDialog, VersionDialog } from "@/components/design/design-dialog";
import { StatusBadge } from "@/components/design/designs-view";
import { HandoffDialog } from "@/components/design/handoff-dialog";
import { FigmaIcon } from "@/components/design/figma-icon";
import { Blank, DesignFrame, useDesignHtml, useFile } from "@/components/design/preview";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { changeDesign, designKeys, fetchDesign, fetchVersions, removeDesignFile } from "@/lib/design/api";
import { KINDS, type DesignStatus } from "@/lib/design/types";
import { fetchPeople } from "@/lib/docs/api";
import { displayName, relativeTime } from "@/lib/format";
import { canManageMembers, canWrite } from "@/lib/rbac";
import { cn } from "@/lib/utils";

const SIZES = [
  ["Desktop", Monitor, "100%"],
  ["Tablet", Tablet, 768],
  ["Phone", Smartphone, 390],
] as const;

/** One design: how it looks, its versions and what is known about it. */
export function DesignView({ id }: { id: string }) {
  const { activeOrg, activeSlug, currentUserId } = useShell();
  const role = useRole("design");
  const writable = canWrite(role);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<number | null>(null);
  const [size, setSize] = useState<(typeof SIZES)[number][2]>("100%");
  const [open, setOpen] = useState<"edit" | "version" | "handoff" | "delete" | "full" | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: design, isPending, isError } = useQuery({
    queryKey: designKeys.one(id),
    queryFn: () => fetchDesign(id),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const { data: versions = [] } = useQuery({
    // A new version, by whoever, is a new list.
    queryKey: [...designKeys.versions(id), design?.version],
    queryFn: () => fetchVersions(id),
    enabled: !!design?.version,
  });
  const { data: people = [] } = useQuery({
    queryKey: ["people", activeOrg.id],
    queryFn: () => fetchPeople(activeOrg.id),
    staleTime: 60_000,
  });
  const number = chosen ?? design?.version ?? null;
  const { html, isError: pageFailed } = useDesignHtml(activeOrg.id, id, number);
  const picture = useFile(design?.image_path ?? null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: designKeys.one(id) }),
      queryClient.invalidateQueries({ queryKey: designKeys.list(activeOrg.id) }),
    ]);

  // One of another workspace has its own address.
  if (isPending || isError || !design || design.org_id !== activeOrg.id)
    return (
      <div className="p-3 md:p-5">
        {isPending ? (
          <Lines />
        ) : isError ? (
          <EmptyState icon={LayoutTemplate} title="Couldn't load the design" text="Check your connection and reload the page." />
        ) : (
          <EmptyState icon={LayoutTemplate} title="This design isn't here" text="It may have been deleted." />
        )}
      </div>
    );

  async function setStatus(status: DesignStatus) {
    setBusy(true);
    const res = await changeDesign("set_design_status", {
      p_design: id,
      p_status: status,
      p_version: status === "approved" && number ? number : null,
    });
    await refresh();
    setBusy(false);
    if (res.error !== null) toast.error(res.error);
    else toast.success({ approved: "Approved. Claude follows it from now on.", draft: "Back to draft", old: "Marked as old" }[status]);
  }
  async function remove() {
    const res = await changeDesign("delete_design", { p_design: id });
    if (res.error !== null) return void toast.error(res.error);
    if (design!.image_path) void removeDesignFile(design!.image_path);
    void queryClient.invalidateQueries({ queryKey: designKeys.list(activeOrg.id) });
    router.push(`/${activeSlug}/design`);
  }
  function download() {
    const url = URL.createObjectURL(new Blob([html!], { type: "text/html" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${design!.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "design"}${number! > 1 ? ` v${number}` : ""}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const approvedThis = design.status === "approved" && (!design.version || design.approved_version === number);
  const who = (person: string | null) => displayName(people.find((p) => p.id === person));

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        back={{ href: `/${activeSlug}/design`, label: "Designs" }}
        icon={LayoutTemplate}
        title={design.title}
        after={<StatusBadge design={design} />}
        action={
          <>
            {number ? (
              <div role="group" aria-label="Width" className="flex gap-0.5 rounded-lg border bg-card p-0.5 max-sm:hidden">
                {SIZES.map(([name, Icon, width]) => (
                  <Button
                    key={name}
                    size="icon-xs"
                    variant={size === width ? "secondary" : "ghost"}
                    aria-pressed={size === width}
                    aria-label={name}
                    title={name}
                    onClick={() => setSize(width)}
                  >
                    <Icon />
                  </Button>
                ))}
              </div>
            ) : null}
            {html !== undefined && (
              <Button size="sm" variant="outline" onClick={() => setOpen("full")}>
                <Maximize2 /> Full screen
              </Button>
            )}
            <Button size="sm" variant={approvedThis ? "default" : "outline"} onClick={() => setOpen("handoff")}>
              <Send /> Hand off
            </Button>
            {writable && !approvedThis && (
              <Button size="sm" disabled={busy} onClick={() => setStatus("approved")}>
                <Check /> {design.version > 1 ? `Approve version ${number}` : "Approve"}
              </Button>
            )}
            {(writable || html !== undefined) && <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button size="icon-sm" variant="outline" aria-label="More">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                {writable && (
                  <>
                    <DropdownMenuItem onSelect={() => setOpen("edit")}>
                      <Pencil /> Edit details
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setOpen("version")}>
                      <FilePlus2 /> {design.version ? "New version" : "Add a page"}
                    </DropdownMenuItem>
                  </>
                )}
                {html !== undefined && (
                  <>
                    <DropdownMenuItem
                      onSelect={() =>
                        navigator.clipboard.writeText(html).then(
                          () => toast.success("HTML copied"),
                          () => toast.error("The browser didn't allow copying."),
                        )
                      }
                    >
                      <Copy /> Copy HTML
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={download}>
                      <Download /> Download HTML
                    </DropdownMenuItem>
                  </>
                )}
                {writable && design.status !== "draft" && (
                  <DropdownMenuItem disabled={busy} onSelect={() => setStatus("draft")}>
                    <RotateCcw /> Back to draft
                  </DropdownMenuItem>
                )}
                {writable && design.status !== "old" && (
                  <DropdownMenuItem disabled={busy} onSelect={() => setStatus("old")}>
                    <Archive /> Mark as old
                  </DropdownMenuItem>
                )}
                {writable && (canManageMembers(role) || design.created_by === currentUserId) && (
                  <DropdownMenuItem variant="destructive" onSelect={() => setOpen("delete")}>
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>}
          </>
        }
      />
      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <div className="flex min-w-0 flex-1 justify-center overflow-auto bg-muted p-3 max-lg:min-h-[70dvh] md:p-5">
          {number ? (
            html !== undefined ? (
              <DesignFrame
                key={number}
                html={html}
                title={design.title}
                className="h-full max-w-full rounded-xl shadow-md"
                style={{ width: size }}
              />
            ) : (
              <Blank failed={pageFailed} />
            )
          ) : design.image_path ? (
            picture.data ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={picture.data} alt={design.title} className="h-fit max-w-full rounded-xl shadow-md" />
            ) : (
              <Blank failed={picture.isError} />
            )
          ) : (
            <div className="my-auto flex flex-col items-center gap-3 text-center">
              <FigmaIcon className="size-10" />
              <p className="text-sm text-muted-foreground">This design is in Figma.</p>
              <Button asChild size="sm" variant="outline">
                <a href={design.figma_url ?? undefined} target="_blank" rel="noreferrer">
                  Open in Figma <ExternalLink />
                </a>
              </Button>
            </div>
          )}
        </div>
        <aside aria-label="About this design" className="w-full shrink-0 space-y-6 overflow-y-auto border-l bg-card p-4 text-sm max-lg:border-t max-lg:border-l-0 lg:w-72">
          <dl className="space-y-3">
            <Detail name="Type">{KINDS[design.kind]}</Detail>
            <Detail name="Added by">
              {who(design.created_by)}, {relativeTime(design.created_at)}
            </Detail>
            {design.figma_url && (
              <Detail name="Figma">
                <a href={design.figma_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline">
                  <FigmaIcon className="size-4" /> Open the file
                </a>
              </Detail>
            )}
            {design.notes && (
              <Detail name="Notes">
                <span className="break-words whitespace-pre-wrap">{design.notes}</span>
              </Detail>
            )}
          </dl>
          {versions.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Versions</h2>
              <ul className="space-y-1">
                {versions.map((v) => (
                  <li key={v.number}>
                    <button
                      type="button"
                      aria-pressed={v.number === number}
                      onClick={() => setChosen(v.number)}
                      className={cn(
                        "w-full rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                        v.number === number ? "tone-soft" : "hover:bg-muted",
                      )}
                    >
                      <span className="flex items-center gap-1.5 font-medium">
                        Version {v.number}
                        {v.number === design.approved_version && <Check className="size-3.5" aria-label="Approved" />}
                      </span>
                      {v.note && <span className="block text-foreground">{v.note}</span>}
                      <span className="block text-xs text-muted-foreground">
                        {who(v.created_by)}
                        {v.via === "mcp" && " through an AI tool"}, {relativeTime(v.created_at)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      {open === "edit" && (
        <DesignDialog
          orgId={activeOrg.id}
          design={design}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            void refresh();
          }}
        />
      )}
      {open === "version" && (
        <VersionDialog
          design={design}
          onClose={() => setOpen(null)}
          onSaved={(n) => {
            setOpen(null);
            setChosen(n);
            void refresh();
          }}
        />
      )}
      {open === "handoff" && <HandoffDialog design={design} version={number ?? 0} approved={approvedThis} onClose={() => setOpen(null)} />}
      <Dialog open={open === "full"} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          className="top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 sm:max-w-none"
        >
          <div className="flex h-11 shrink-0 items-center justify-between border-b pr-2 pl-4">
            <DialogTitle className="truncate text-sm">{design.title}</DialogTitle>
            <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>
              <X /> Close
            </Button>
          </div>
          {html !== undefined && <DesignFrame html={html} title={design.title} className="min-h-0 w-full flex-1" />}
        </DialogContent>
      </Dialog>
      <AlertDialog open={open === "delete"} onOpenChange={(o) => !o && setOpen(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{design.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Its versions go too. This can&apos;t be undone. To keep it without Claude following it, mark it as old.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={remove}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const Detail = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-xs text-muted-foreground">{name}</dt>
    <dd>{children}</dd>
  </div>
);
