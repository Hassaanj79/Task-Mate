"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { ExternalLink, ImagePlus, Link as LinkIcon, Loader2, Table2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { ConfirmDelete } from "@/components/crm/confirm";
import { LinkPicker } from "@/components/docs/doc-editor";
import { useArticles, useSites } from "@/components/support/parts";
import { useSupport } from "@/components/support/support-context";
import { Toolbar, ToolbarButton } from "@/components/task/rich-text-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import { supportKeys, uploadArticlePicture } from "@/lib/support/api";
import type { Article, ArticleBody } from "@/lib/support/types";

const ALL_SITES = "all";
type Changes = Partial<Pick<Article, "title" | "summary" | "topic" | "site_id" | "body" | "source_url" | "published">>;

export function ArticleEditor({ id }: { id: string }) {
  const { orgId, base } = useSupport();
  const { data, isPending, isError } = useQuery({
    queryKey: [...supportKeys.articles(orgId), id],
    queryFn: async () => {
      const { data, error } = await createClient().from("support_articles").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
    // Read fresh each time it's opened, and never while someone types.
    staleTime: Infinity,
    gcTime: 0,
  });
  if (isPending) return <div className="mx-auto max-w-3xl space-y-4 p-6"><Skeleton className="h-9 w-2/3" /><Skeleton className="h-64" /></div>;
  if (isError || !data)
    return <div className="p-3 md:p-5"><EmptyState text={isError ? "The article couldn't be loaded. Reload the page to try again." : "This article isn't there anymore."} /></div>;
  return <Loaded article={data} back={`${base}/articles`} />;
}

/** Saves what changed a moment after the last change, and when leaving. */
function useSaving(id: string, orgId: string) {
  const qc = useQueryClient();
  const [state, setState] = useState<"saved" | "saving" | "failed">("saved");
  const waiting = useRef<Changes>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busy = useRef<Promise<boolean>>(Promise.resolve(true));

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    busy.current = busy.current.then(async () => {
      const changes = waiting.current;
      if (Object.keys(changes).length === 0) return true;
      waiting.current = {};
      const { error } = await createClient().from("support_articles").update(changes).eq("id", id);
      if (error) {
        // Newer changes win over those that didn't make it.
        waiting.current = { ...changes, ...waiting.current };
        setState("failed");
        return false;
      }
      if (Object.keys(waiting.current).length === 0) setState("saved");
      void qc.invalidateQueries({ queryKey: supportKeys.articles(orgId), exact: true });
      return true;
    });
    return busy.current;
  }, [id, orgId, qc]);

  const save = useCallback(
    (changes: Changes) => {
      Object.assign(waiting.current, changes);
      setState("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 900);
    },
    [flush],
  );
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.keys(waiting.current).length === 0) return;
      void flush();
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      void flush();
    };
  }, [flush]);
  const forget = useCallback(() => {
    clearTimeout(timer.current);
    waiting.current = {};
  }, []);
  return { state, save, flush, forget };
}

function Loaded({ article, back }: { article: Article; back: string }) {
  const { orgId, canAnswer } = useSupport();
  const qc = useQueryClient();
  const router = useRouter();
  const sites = useSites();
  const all = useArticles();
  const topics = useId();
  const { state, save, flush, forget } = useSaving(article.id, orgId);
  const [a, setA] = useState(article);
  const [deleting, setDeleting] = useState(false);
  const site = sites.data?.find((s) => s.id === a.site_id) ?? sites.data?.[0];

  function change(changes: Changes) {
    setA((x) => ({ ...x, ...changes }));
    // The database wants a title for what's published; it's saved once there is one.
    if (a.published && changes.title !== undefined && !changes.title.trim()) return;
    save(changes);
  }
  async function publish() {
    if (!a.published && !a.title.trim()) return void toast.error("Give the article a title first.");
    const published = !a.published;
    save({ published });
    if (!(await flush())) return void toast.error("That didn't work. Try again.");
    setA((x) => ({ ...x, published }));
    toast.success(published ? "Published" : "Only the team sees it now");
  }
  async function remove() {
    forget();
    const { error } = await createClient().from("support_articles").delete().eq("id", a.id);
    if (error) return void toast.error("The article couldn't be deleted.");
    void qc.invalidateQueries({ queryKey: supportKeys.articles(orgId), exact: true });
    router.push(back);
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={a.title || "Untitled"} back={{ href: back, label: "Help articles" }}
        after={
          canAnswer && <span role="status" className="text-xs text-muted-foreground">
            {a.published && !a.title.trim() ? "A published article needs a title" : state === "saving" ? "Saving…" : state === "failed" ? <>Not saved. <button type="button" className="font-medium underline" onClick={() => void flush()}>Try again</button></> : "Saved"}
          </span>
        }
        action={
          <>
            {canAnswer && <Button variant="ghost" size="icon-sm" aria-label="Delete the article" title="Delete the article" onClick={() => setDeleting(true)}><Trash2 /></Button>}
            {a.source_url && <Button variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(a.source_url!).then(() => toast.success("Link copied"), () => toast.error("The link couldn't be copied."))}><LinkIcon /> Copy link</Button>}
            {a.published && site && <Button variant="outline" size="sm" asChild><a href={a.source_url ?? `/h/${site.key}/${a.id}`} target="_blank" rel="noopener noreferrer"><ExternalLink /> View</a></Button>}
            {canAnswer && <Button size="sm" variant={a.published ? "outline" : "default"} onClick={() => void publish()}>{a.published ? "Unpublish" : "Publish"}</Button>}
          </>
        }
      />
      <PageBody width="narrow">
        {canAnswer && a.published && <p className="text-[13px] text-muted-foreground">This article is published: visitors see your changes as soon as they&apos;re saved.</p>}
        <fieldset disabled={!canAnswer} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="article-title">Title</Label>
            <Input id="article-title" maxLength={200} placeholder="How do I change my order?" value={a.title} onChange={(e) => change({ title: e.target.value })} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="article-summary">Summary</Label>
            <Input id="article-summary" maxLength={300} placeholder="One line, shown in the list" value={a.summary} onChange={(e) => change({ summary: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="article-topic">Topic</Label>
            <Input id="article-topic" list={topics} maxLength={80} placeholder="Such as Orders or Billing" value={a.topic} onChange={(e) => change({ topic: e.target.value })} />
            <datalist id={topics}>{[...new Set(all.data?.map((x) => x.topic).filter(Boolean))].map((t) => <option key={t} value={t} />)}</datalist>
          </div>
          {(sites.data?.length ?? 0) > 1 && (
            <div className="space-y-1.5">
              <Label htmlFor="article-site">Shown on</Label>
              <Select value={a.site_id ?? ALL_SITES} onValueChange={(v) => change({ site_id: v === ALL_SITES ? null : v })}>
                <SelectTrigger id="article-site" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_SITES}>All websites</SelectItem>
                  {sites.data!.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="article-link">Link on your website</Label>
            <Input
              id="article-link" type="url" maxLength={500} placeholder="https://" defaultValue={a.source_url ?? ""} aria-describedby="article-link-help"
              onBlur={(e) => {
                const url = e.target.value.trim();
                if (url === (a.source_url ?? "")) return;
                if (url && !/^https:\/\/[^\s<>"]+$/.test(url)) return void toast.error("The link should start with https://");
                if (url && all.data?.some((x) => x.id !== a.id && x.source_url === url)) return void toast.error("Another article already has this link.");
                change({ source_url: url || null });
              }}
            />
            <p id="article-link-help" className="text-xs text-muted-foreground">If the article is on your website too, customers get this link.</p>
          </div>
        </fieldset>
        <Text body={article.body} orgId={orgId} editable={canAnswer} onChange={(body) => change({ body })} />
      </PageBody>
      {deleting && <ConfirmDelete title="Delete this article?" text="Links to it stop working. This can't be undone." onClose={() => setDeleting(false)} onConfirm={() => void remove()} />}
    </div>
  );
}

function Text({ body, orgId, editable, onChange }: { body: ArticleBody | null; orgId: string; editable: boolean; onChange: (body: ArticleBody) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const made = useRef<Editor | null>(null);

  async function add(files: File[]) {
    for (const file of files) {
      setUploading((n) => n + 1);
      try {
        const src = await uploadArticlePicture(orgId, file);
        const e = made.current;
        if (e && !e.isDestroyed) e.chain().focus().insertContent({ type: "image", attrs: { src, alt: file.name.replace(/\.\w+$/, "").slice(0, 200) } }).run();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "The picture couldn't be uploaded.");
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }
  const pictures = (dt: DataTransfer | null) => [...(dt?.files ?? [])].filter((f) => f.type.startsWith("image/"));
  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), Image.configure({ allowBase64: false }), TableKit.configure({ table: { resizable: false } })],
    content: (body as object | null) ?? undefined,
    immediatelyRender: false,
    editable,
    editorProps: {
      attributes: { class: "tm-rich max-w-none min-h-72 pb-10 focus:outline-none", "aria-label": "Text of the article", role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        const files = pictures(event.clipboardData);
        if (files.length === 0 || event.clipboardData?.types.includes("text/html")) return false;
        void add(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = pictures(event.dataTransfer);
        if (files.length === 0) return false;
        event.preventDefault();
        void add(files);
        return true;
      },
    },
    // Plain objects: what the editor hands out has none of an object's own ways.
    onUpdate: ({ editor: e }) => onChange(JSON.parse(JSON.stringify(e.getJSON())) as ArticleBody),
  });
  useEffect(() => {
    made.current = editor;
  }, [editor]);
  const on = useEditorState({ editor, selector: ({ editor: e }) => ({ link: e?.isActive("link") ?? false, table: e?.isActive("table") ?? false, empty: e?.isEmpty ?? false }) });
  if (!editor) return <Skeleton className="h-72" />;
  return (
    <div className="rounded-xl border bg-card">
      {editable && (
        <div className="sticky top-0 z-10 rounded-t-xl border-b bg-card px-2 py-1.5">
          <Toolbar editor={editor}>
            <span className="mx-0.5 h-4 w-px bg-border" />
            <LinkPicker editor={editor} active={on?.link ?? false} />
            <ToolbarButton label="Add a picture" disabled={uploading > 0} onClick={() => picker.current?.click()}>{uploading > 0 ? <Loader2 className="animate-spin" /> : <ImagePlus />}</ToolbarButton>
            <ToolbarButton label="Add a table" disabled={on?.table} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()}><Table2 /></ToolbarButton>
            {on?.table && (
              <>
                <Button type="button" variant="ghost" size="sm" onClick={() => editor.chain().focus().addRowAfter().run()}>Add row</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => editor.chain().focus().addColumnAfter().run()}>Add column</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => editor.chain().focus().deleteRow().run()}>Delete row</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => editor.chain().focus().deleteColumn().run()}>Delete column</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => editor.chain().focus().deleteTable().run()}>Delete table</Button>
              </>
            )}
          </Toolbar>
          <input
            ref={picker} type="file" hidden multiple accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              void add(files);
            }}
          />
        </div>
      )}
      <div className="relative px-4 pt-4 md:px-6">
        {editable && on?.empty && <p className="pointer-events-none absolute text-sm leading-[1.6] text-muted-foreground">Write the answer. Paste or drop pictures anywhere.</p>}
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
