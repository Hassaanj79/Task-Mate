"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import {
  ArrowLeft,
  CloudOff,
  History,
  ListTree,
  Loader2,
  MessageSquare,
  Plus,
  ScrollText,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useShell } from "@/components/app/shell-context";
import { DocComments } from "@/components/docs/doc-comments";
import { DocEditor } from "@/components/docs/doc-editor";
import { DocActivity, DocVersions } from "@/components/docs/doc-history";
import { DocIcon, IconPicker } from "@/components/docs/doc-icon";
import { Person, ShareDoc } from "@/components/docs/share-doc";
import { EmptyState } from "@/components/app/empty-state";
import { changeDoc, createDoc, docKeys, fetchDoc, fetchPages, fetchPeople, type DocRow } from "@/lib/docs/api";
import { DocSync } from "@/lib/docs/sync";
import { docTitle, type DocAccess } from "@/lib/docs/types";
import { displayName, orgColor } from "@/lib/format";
import type { Profile } from "@/lib/database.types";
import { cn } from "@/lib/utils";

export function DocPage({ docId }: { docId: string }) {
  const { activeOrg, activeSlug } = useShell();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: docKeys.one(docId),
    queryFn: () => fetchDoc(docId),
  });
  const { data: people } = useQuery({
    queryKey: ["people", activeOrg.id],
    queryFn: () => fetchPeople(activeOrg.id),
    staleTime: 60_000,
  });
  if (isError && !data)
    return (
      <div className="p-6">
        <EmptyState title="Couldn't open this document" text="Check your connection and try again.">
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </EmptyState>
      </div>
    );
  if (isLoading || !people)
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 p-8">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  if (!data || data.access === 0 || data.doc.org_id !== activeOrg.id)
    return (
      <div className="p-6">
        <EmptyState
          title="You can't open this document"
          text="It was deleted, or it isn't shared with you. Whoever sent you the link can share it."
        >
          <Button asChild variant="outline">
            <Link href={`/${activeSlug}/docs`}>All docs</Link>
          </Button>
        </EmptyState>
      </div>
    );
  // Changing what someone may do starts the editor again.
  return (
    <OpenDoc
      key={`${docId}:${Math.min(data.access, 3)}:${data.doc.archived_at !== null}`}
      doc={data.doc}
      access={data.access}
      people={people}
    />
  );
}

const PANELS = [
  { id: "comments", name: "Comments", icon: MessageSquare },
  { id: "activity", name: "Activity", icon: ScrollText },
  { id: "versions", name: "Versions", icon: History },
] as const;
type Panel = (typeof PANELS)[number]["id"];

function OpenDoc({ doc, access, people }: { doc: DocRow; access: DocAccess; people: Profile[] }) {
  const { activeOrg, activeSlug, currentUserId, projects } = useShell();
  const queryClient = useQueryClient();
  const router = useRouter();
  const rootId = doc.root_id ?? doc.id;
  const trashed = doc.archived_at !== null;
  const canEdit = access >= 3 && !trashed;
  const { data: pages = [] } = useQuery({
    queryKey: docKeys.pages(rootId),
    queryFn: () => fetchPages(rootId),
    // Someone on another page of the document isn't on this page's live channel.
    refetchInterval: 15_000,
  });
  const root = pages.find((p) => p.id === rootId) ?? (doc.root_id ? null : doc);
  const mentions = useMemo(() => people.map((p) => ({ id: p.id, label: displayName(p) })), [people]);
  const me = people.find((p) => p.id === currentUserId);

  const [panel, setPanel] = useState<Panel | null>(null);
  const [showPages, setShowPages] = useState(false);
  const [quote, setQuote] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: docKeys.one(doc.id) });
    void queryClient.invalidateQueries({ queryKey: docKeys.one(rootId) });
    void queryClient.invalidateQueries({ queryKey: docKeys.list(activeOrg.id) });
  }
  const refreshNow = useRef(refresh);
  useEffect(() => {
    refreshNow.current = refresh;
  });

  const [sync, setSync] = useState<DocSync | null>(null);
  useEffect(() => {
    const s = new DocSync(doc.id, currentUserId, canEdit, () => refreshNow.current());
    setSync(s);
    void s.start();
    return () => s.stop();
  }, [doc.id, currentUserId, canEdit]);

  /** For changes the others should see at once. */
  function changed() {
    refresh();
    sync?.announceDetails();
  }

  async function addPage(parentId: string) {
    const res = await createDoc({ orgId: activeOrg.id, parentId });
    if ("error" in res) return void toast.error(res.error);
    changed();
    router.push(`/${activeSlug}/docs/${res.id}`);
  }
  async function trash(archive: boolean) {
    const error = await changeDoc("archive_doc", { p_doc: doc.id, p_archive: archive });
    if (error) return void toast.error(error);
    changed();
    if (!archive) return;
    toast.success("Moved to the trash", {
      action: {
        label: "Undo",
        onClick: async () => {
          const failed = await changeDoc("archive_doc", { p_doc: doc.id, p_archive: false });
          if (failed) toast.error(failed);
          refresh();
        },
      },
    });
    router.push(doc.parent_id ? `/${activeSlug}/docs/${doc.parent_id}` : `/${activeSlug}/docs`);
  }

  /** From the title into the text, with what was typed before it was ready. */
  function startText(typed: string) {
    if (!editor) return;
    editor.commands.setTextSelection(1);
    // At once; the editor's own command waits for the next frame, and a letter
    // typed until then would end up in the title.
    editor.view.focus();
    if (typed)
      editor.commands.insertContent(
        typed.split("\n").map((text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] })),
      );
  }

  /** Selects the words a comment is about, wherever they are now. */
  function showQuote(words: string) {
    if (!editor) return;
    let found: { from: number; to: number } | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (found) return false;
      if (!node.isTextblock) return true;
      const line = words.split("\n")[0];
      const at = node.textBetween(0, node.content.size, " ", " ").indexOf(line);
      if (at >= 0) found = { from: pos + 1 + at, to: Math.min(pos + 1 + at + line.length, pos + 1 + node.content.size) };
      return false;
    });
    if (!found) return void toast("Those words aren't in the text any more.");
    editor.chain().focus().setTextSelection(found).scrollIntoView().run();
  }

  const crumbs: DocRow[] = [];
  for (let p = doc.parent_id; p; ) {
    const parent = pages.find((x) => x.id === p);
    if (!parent) break;
    crumbs.unshift(parent);
    p = parent.parent_id;
  }
  const project = projects.find((p) => p.id === doc.project_id);
  const hasPages = pages.some((p) => p.root_id && !p.archived_at);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 tone-wash border-b px-3 py-2 md:px-5">
        <Button asChild size="icon-sm" variant="ghost" title="All docs">
          <Link href={`/${activeSlug}/docs`} aria-label="All docs">
            <ArrowLeft />
          </Link>
        </Button>
        {(hasPages || canEdit) && (
          <Button
            size="icon-sm"
            variant="ghost"
            className="lg:hidden"
            title="Pages"
            aria-label="Pages"
            aria-expanded={showPages}
            onClick={() => setShowPages(!showPages)}
          >
            <ListTree />
          </Button>
        )}
        <nav aria-label="Where this page is" className="flex min-w-0 flex-1 items-center gap-1 text-sm text-muted-foreground">
          {project && (
            <Link href={`/${activeSlug}/projects/${project.id}/docs`} className="truncate hover:text-foreground max-sm:hidden">
              {project.name}
            </Link>
          )}
          {project && <span className="max-sm:hidden">/</span>}
          {crumbs.map((c) => (
            <span key={c.id} className="flex min-w-0 items-center gap-1 max-sm:hidden">
              <Link href={`/${activeSlug}/docs/${c.id}`} className="truncate hover:text-foreground">
                {docTitle(c)}
              </Link>
              /
            </span>
          ))}
          <span className="truncate text-foreground">{docTitle(doc)}</span>
        </nav>
        {sync && <Status sync={sync} canEdit={canEdit} />}
        {sync && <Viewers sync={sync} people={people} meId={currentUserId} />}
        <div className="flex items-center gap-1">
          {PANELS.filter((p) => p.id !== "versions" || access >= 3).map((p) => (
            <Button
              key={p.id}
              size="icon-sm"
              variant={panel === p.id ? "secondary" : "ghost"}
              title={p.name}
              aria-label={p.name}
              aria-pressed={panel === p.id}
              onClick={() => setPanel(panel === p.id ? null : p.id)}
            >
              <p.icon />
            </Button>
          ))}
          {!trashed && access >= (doc.root_id ? 3 : 4) && (
            <Button size="icon-sm" variant="ghost" title="Move to trash" aria-label="Move to trash" onClick={() => trash(true)}>
              <Trash2 />
            </Button>
          )}
        </div>
        {root && !trashed && (
          <ShareDoc
            doc={root}
            isPage={doc.root_id !== null}
            full={access === 4}
            projectName={project?.name ?? null}
            people={people}
            onChanged={changed}
          />
        )}
      </header>

      {trashed && (
        <div className="flex shrink-0 items-center justify-center gap-3 bg-secondary px-4 py-2 text-sm">
          This page is in the trash.
          {access >= (doc.root_id ? 3 : 4) && (
            <Button size="sm" variant="outline" onClick={() => trash(false)}>
              Restore
            </Button>
          )}
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {(hasPages || canEdit) && (
          <aside
            aria-label="Pages"
            className={cn(
              "w-60 shrink-0 overflow-y-auto border-r bg-background p-2",
              showPages ? "max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-30 max-lg:shadow-lg" : "max-lg:hidden",
            )}
          >
            <Pages
              pages={pages.filter((p) => !p.archived_at || p.id === doc.id)}
              parent={null}
              depth={0}
              current={doc.id}
              slug={activeSlug}
              onAdd={canEdit ? addPage : undefined}
              onGo={() => setShowPages(false)}
            />
            {canEdit && (
              <Button
                variant="ghost"
                size="sm"
                className="mt-1 w-full justify-start text-muted-foreground"
                onClick={() => addPage(rootId)}
              >
                <Plus /> Add page
              </Button>
            )}
          </aside>
        )}

        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-5 py-6 md:px-10">
            <Title key={doc.id} doc={doc} canEdit={canEdit} onChanged={changed} onLeave={editor && canEdit ? startText : null} />
            {sync && (
              <Text sync={sync}>
                <DocEditor
                  key={sync.ydoc.guid}
                  sync={sync}
                  me={{ id: currentUserId, name: displayName(me) }}
                  people={mentions}
                  orgId={activeOrg.id}
                  docId={doc.id}
                  canEdit={canEdit}
                  canComment={access >= 2 && !trashed}
                  onMention={(p_user) => void changeDoc("mention_in_doc", { p_doc: doc.id, p_user })}
                  onComment={(words) => {
                    setQuote(words);
                    setPanel("comments");
                  }}
                  onReady={setEditor}
                />
              </Text>
            )}
          </div>
        </main>

        {panel && (
          <aside
            aria-label={PANELS.find((p) => p.id === panel)!.name}
            className="flex w-[22rem] max-w-full shrink-0 flex-col border-l bg-background max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-lg"
          >
            <div className="flex h-11 shrink-0 items-center justify-between border-b px-4">
              <h2 className="text-sm font-semibold">{PANELS.find((p) => p.id === panel)!.name}</h2>
              <Button size="icon-sm" variant="ghost" aria-label="Close" onClick={() => setPanel(null)}>
                <X />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {panel === "comments" && (
                <DocComments
                  docId={doc.id}
                  access={trashed ? 1 : access}
                  meId={currentUserId}
                  people={people}
                  mentions={mentions}
                  quote={quote}
                  onQuoteDone={() => setQuote(null)}
                  onShowQuote={showQuote}
                />
              )}
              {panel === "activity" && <DocActivity docId={doc.id} people={people} />}
              {panel === "versions" && (
                <DocVersions
                  docId={doc.id}
                  people={people}
                  mentions={mentions}
                  onRestore={(v) => {
                    if (!editor || !canEdit) return void toast.error("This page can't be edited right now.");
                    editor.chain().setContent(v.content).run();
                    toast.success("Restored");
                  }}
                />
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

/** Shows the editor once the text is here. */
function Text({ sync, children }: { sync: DocSync; children: React.ReactNode }) {
  const status = useSyncExternalStore(sync.subscribe, sync.getStatus, sync.getStatus);
  if (status.state !== "loading") return children;
  return (
    <div className="space-y-3">
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-4/5" />
      {status.problem && <p className="text-sm text-muted-foreground">{status.problem}</p>}
    </div>
  );
}

function Status({ sync, canEdit }: { sync: DocSync; canEdit: boolean }) {
  const { state, problem } = useSyncExternalStore(sync.subscribe, sync.getStatus, sync.getStatus);
  return (
    <span role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {state === "saving" && (
        <>
          <Loader2 className="size-3.5 animate-spin" /> Saving…
        </>
      )}
      {state === "saved" && (canEdit ? "Saved" : "Read only")}
      {(state === "offline" || state === "stopped") && (
        <span className="flex items-center gap-1.5 font-medium text-destructive">
          <CloudOff className="size-3.5" />
          {problem ?? "Offline. Keep this page open; it saves when you're back."}
        </span>
      )}
    </span>
  );
}

function Viewers({ sync, people, meId }: { sync: DocSync; people: Profile[]; meId: string }) {
  const viewers = useSyncExternalStore(sync.subscribe, sync.getViewers, sync.getViewers);
  const ids = [...new Set(viewers.map((v) => v.user))].filter((id) => id !== meId);
  if (ids.length === 0) return null;
  const names = ids.map((id) => displayName(people.find((p) => p.id === id)));
  return (
    <div className="flex -space-x-1.5" role="group" aria-label={`Also here: ${names.join(", ")}`}>
      {ids.slice(0, 5).map((id) => (
        <span key={id} className="rounded-full ring-2" style={{ "--tw-ring-color": orgColor(id) } as React.CSSProperties}>
          <Person person={people.find((p) => p.id === id)} size="size-6" />
        </span>
      ))}
      {ids.length > 5 && <span className="pl-3 text-xs text-muted-foreground">+{ids.length - 5}</span>}
    </div>
  );
}

function Title({
  doc,
  canEdit,
  onChanged,
  onLeave,
}: {
  doc: DocRow;
  canEdit: boolean;
  onChanged: () => void;
  /** Moves on to the text; null while it isn't ready. */
  onLeave: ((typed: string) => void) | null;
}) {
  // What's being typed; null shows the saved one, which others change too.
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Typed after Enter, while the text isn't ready to take it; null before Enter.
  const early = useRef<string | null>(null);
  useEffect(() => {
    if (!onLeave || early.current === null) return;
    const typed = early.current;
    early.current = null;
    onLeave(typed);
  }, [onLeave]);

  async function save(title: string, icon: string | null) {
    clearTimeout(timer.current);
    if (title.trim() === doc.title && icon === doc.icon) return;
    const error = await changeDoc("rename_doc", { p_doc: doc.id, p_title: title, p_icon: icon });
    if (error) toast.error(error);
    onChanged();
  }
  const latest = useRef({ draft, save, icon: doc.icon });
  useEffect(() => {
    latest.current = { draft, save, icon: doc.icon };
  });
  useEffect(
    () => () => {
      const { draft: left, save: go, icon } = latest.current;
      if (left !== null) void go(left, icon);
    },
    [],
  );

  return (
    <div className="mb-4 flex items-start gap-2">
      {canEdit ? (
        <IconPicker icon={doc.icon} onPick={(icon) => save(draft ?? doc.title, icon)} />
      ) : (
        doc.icon && <DocIcon icon={doc.icon} className="mt-2 size-8 text-3xl" />
      )}
      <textarea
        aria-label="Title"
        rows={1}
        readOnly={!canEdit}
        maxLength={300}
        placeholder="Untitled"
        value={draft ?? doc.title}
        autoFocus={canEdit && !doc.title}
        onChange={(e) => {
          if (early.current !== null) {
            early.current += e.target.value.slice((draft ?? doc.title).length);
            return;
          }
          const title = e.target.value.replaceAll("\n", " ");
          setDraft(title);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void latest.current.save(title, latest.current.icon), 800);
        }}
        onBlur={async () => {
          early.current = null;
          if (draft === null) return;
          await save(draft, doc.icon);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (onLeave) onLeave("");
          else early.current = early.current === null ? "" : `${early.current}\n`;
        }}
        className="field-sizing-content min-w-0 flex-1 resize-none bg-transparent pt-1 text-[2rem] font-semibold leading-tight tracking-[-0.035em] outline-none placeholder:text-muted-foreground/60"
      />
    </div>
  );
}

function Pages({
  pages,
  parent,
  depth,
  current,
  slug,
  onAdd,
  onGo,
}: {
  pages: DocRow[];
  parent: string | null;
  depth: number;
  current: string;
  slug: string;
  onAdd?: (parentId: string) => void;
  onGo: () => void;
}) {
  return pages
    .filter((p) => p.parent_id === parent)
    .map((p) => (
      <div key={p.id}>
        <div
          className={cn(
            "group/page flex items-center rounded-md pr-1 text-sm transition hover:bg-muted",
            p.id === current && "bg-accent font-medium text-accent-foreground hover:bg-accent",
          )}
          style={{ paddingLeft: 6 + Math.min(depth, 6) * 14 }}
        >
          <Link
            href={`/${slug}/docs/${p.id}`}
            onClick={onGo}
            aria-current={p.id === current ? "page" : undefined}
            className="flex min-w-0 flex-1 items-center gap-2 py-1.5"
          >
            <DocIcon icon={p.icon} />
            <span className="truncate">{docTitle(p)}</span>
          </Link>
          {onAdd && (
            <button
              type="button"
              title={`Add a page in ${docTitle(p)}`}
              aria-label={`Add a page in ${docTitle(p)}`}
              onClick={() => onAdd(p.id)}
              className="rounded p-1 text-muted-foreground hover:text-foreground focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/page:opacity-100"
            >
              <Plus className="size-3.5" />
            </button>
          )}
        </div>
        <Pages {...{ pages, current, slug, onAdd, onGo }} parent={p.id} depth={depth + 1} />
      </div>
    ));
}
