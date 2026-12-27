"use client";

import { useEffect, useId, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BetweenHorizontalEnd,
  BetweenVerticalEnd,
  Highlighter,
  ImagePlus,
  Link2,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  Minus,
  Redo2,
  Table2,
  Trash2,
  Underline,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { docClass } from "@/components/docs/doc-text";
import { Toolbar, ToolbarButton } from "@/components/task/rich-text-editor";
import { docExtensions, editingExtensions, HIGHLIGHTS } from "@/lib/docs/extensions";
import { uploadDocImage } from "@/lib/docs/images";
import type { DocSync } from "@/lib/docs/sync";
import { orgColor } from "@/lib/format";
import type { MentionMember } from "@/lib/mention";
import { cn } from "@/lib/utils";

/** The person's cursor, with their name. */
function caret(user: Record<string, unknown>) {
  const el = document.createElement("span");
  el.className = "collaboration-carets__caret";
  const color = orgColor(String(user.id ?? ""));
  el.style.borderColor = color;
  const name = document.createElement("div");
  name.className = "collaboration-carets__label";
  name.style.backgroundColor = color;
  name.textContent = String(user.name ?? "Someone").slice(0, 60);
  el.append(name);
  return el;
}

export function DocEditor({
  sync,
  me,
  people,
  orgId,
  docId,
  canEdit,
  canComment,
  onMention,
  onComment,
  onReady,
}: {
  sync: DocSync;
  me: { id: string; name: string };
  people: MentionMember[];
  orgId: string;
  docId: string;
  canEdit: boolean;
  canComment: boolean;
  onMention: (userId: string) => void;
  onComment: (quote: string) => void;
  onReady: (editor: Editor | null) => void;
}) {
  const picker = useId();
  const pickImages = () => document.getElementById(picker)?.click();
  const [uploading, setUploading] = useState(0);
  const editorRef = useRef<Editor | null>(null);

  async function addImages(files: File[], at?: number) {
    setUploading((n) => n + 1);
    for (const file of files) {
      try {
        const path = await uploadDocImage(file, orgId, docId);
        const e = editorRef.current;
        if (!e || e.isDestroyed) break;
        const node = { type: "image", attrs: { path, alt: file.name.slice(0, 200) } };
        if (at === undefined) e.chain().focus().insertContent(node).run();
        else e.chain().focus().insertContentAt(Math.min(at, e.state.doc.content.size), node).run();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "The image couldn't be uploaded.");
      }
    }
    setUploading((n) => n - 1);
  }
  const pictures = (dt: DataTransfer | null) => Array.from(dt?.files ?? []).filter((f) => f.type.startsWith("image/"));

  // Made once: a new list on every render would rebuild the editor's state.
  const [extensions] = useState(() => [
    ...docExtensions(people, onMention),
    ...(canEdit ? editingExtensions(pickImages) : []),
    Collaboration.configure({ fragment: sync.text }),
    CollaborationCaret.configure({ provider: { awareness: sync.awareness }, user: me, render: caret }),
  ]);
  const editor = useEditor({
    extensions,
    editable: canEdit,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: cn(docClass, "min-h-[45vh] pb-24"), "aria-label": "Document text" },
      handlePaste: (_view, event) => {
        const files = pictures(event.clipboardData);
        // Copied from a page or a document, the text matters, not the picture of it.
        if (!canEdit || files.length === 0 || event.clipboardData?.types.includes("text/html")) return false;
        void addImages(files);
        return true;
      },
      handleDrop: (view, event) => {
        const files = pictures(event.dataTransfer);
        if (!canEdit || files.length === 0) return false;
        event.preventDefault();
        void addImages(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
  });
  useEffect(() => {
    editorRef.current = editor;
    onReady(editor);
    return () => onReady(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const empty = useEditorState({ editor, selector: ({ editor: e }) => e?.isEmpty ?? false });
  if (!editor) return <div className="min-h-[45vh]" />;

  return (
    <>
      {canEdit && (
        <div className="sticky top-0 z-20 -mx-2 mb-4 border-b bg-background px-2 py-1.5">
          <DocToolbar editor={editor}>
            <ToolbarButton label="Add an image" disabled={uploading > 0} onClick={pickImages}>
              {uploading > 0 ? <Loader2 className="animate-spin" /> : <ImagePlus />}
            </ToolbarButton>
          </DocToolbar>
          <input
            id={picker}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
            multiple
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length) void addImages(files);
            }}
          />
        </div>
      )}
      <div className="relative">
        {empty && (
          <p className="pointer-events-none absolute inset-x-0 top-0 leading-[1.7] text-muted-foreground">
            {canEdit ? "Write something, or type / for headings, lists, tables and more" : "Nothing here yet."}
          </p>
        )}
        <EditorContent editor={editor} />
      </div>
      {canComment && (
        <BubbleMenu
          editor={editor}
          pluginKey="commentMenu"
          shouldShow={({ state }) =>
            !state.selection.empty && state.doc.textBetween(state.selection.from, state.selection.to, " ").trim() !== ""
          }
          className="z-30"
        >
          <Button
            size="sm"
            variant="outline"
            className="bg-popover shadow-md"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const { from, to } = editor.state.selection;
              onComment(editor.state.doc.textBetween(from, to, " ").trim().slice(0, 500));
              // Puts the button away; it would cover the text.
              editor.commands.setTextSelection(to);
            }}
          >
            <MessageSquarePlus /> Comment
          </Button>
        </BubbleMenu>
      )}
    </>
  );
}

const Line = () => <span className="mx-0.5 h-4 w-px bg-border" />;

function DocToolbar({ editor, children }: { editor: Editor; children: React.ReactNode }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      underline: e.isActive("underline"),
      checklist: e.isActive("taskList"),
      left: e.isActive({ textAlign: "left" }),
      center: e.isActive({ textAlign: "center" }),
      right: e.isActive({ textAlign: "right" }),
      link: e.isActive("link"),
      highlight: e.isActive("highlight"),
      table: e.isActive("table"),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  return (
    <>
      <Toolbar editor={editor}>
        <Line />
        <ToolbarButton label="Underline" active={on.underline} onClick={() => run().toggleUnderline().run()}>
          <Underline />
        </ToolbarButton>
        <HighlightPicker editor={editor} active={on.highlight} />
        <LinkPicker editor={editor} active={on.link} />
        <Line />
        <ToolbarButton label="Checklist" active={on.checklist} onClick={() => run().toggleTaskList().run()}>
          <ListChecks />
        </ToolbarButton>
        <ToolbarButton
          label="Table"
          active={on.table}
          disabled={on.table}
          onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        >
          <Table2 />
        </ToolbarButton>
        {children}
        <ToolbarButton label="Divider" onClick={() => run().setHorizontalRule().run()}>
          <Minus />
        </ToolbarButton>
        <Line />
        <ToolbarButton label="Align left" active={on.left} onClick={() => run().unsetTextAlign().run()}>
          <AlignLeft />
        </ToolbarButton>
        <ToolbarButton label="Align center" active={on.center} onClick={() => run().toggleTextAlign("center").run()}>
          <AlignCenter />
        </ToolbarButton>
        <ToolbarButton label="Align right" active={on.right} onClick={() => run().toggleTextAlign("right").run()}>
          <AlignRight />
        </ToolbarButton>
        <Line />
        <ToolbarButton label="Undo" disabled={!on.undo} onClick={() => run().undo().run()}>
          <Undo2 />
        </ToolbarButton>
        <ToolbarButton label="Redo" disabled={!on.redo} onClick={() => run().redo().run()}>
          <Redo2 />
        </ToolbarButton>
      </Toolbar>
      {on.table && (
        <div role="toolbar" aria-label="Table" className="mt-1 flex flex-wrap items-center gap-1 text-muted-foreground">
          <TableButton icon={<BetweenVerticalEnd />} label="Add column" onClick={() => run().addColumnAfter().run()} />
          <TableButton icon={<BetweenHorizontalEnd />} label="Add row" onClick={() => run().addRowAfter().run()} />
          <TableButton icon={<Trash2 />} label="Column" say="Delete column" onClick={() => run().deleteColumn().run()} />
          <TableButton icon={<Trash2 />} label="Row" say="Delete row" onClick={() => run().deleteRow().run()} />
          <TableButton icon={<Trash2 />} label="Table" say="Delete table" onClick={() => run().deleteTable().run()} />
        </div>
      )}
    </>
  );
}

function TableButton({
  icon,
  label,
  say = label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  say?: string;
  onClick: () => void;
}) {
  return (
    <Button
      size="xs"
      variant="ghost"
      title={say}
      aria-label={say}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon} {label}
    </Button>
  );
}

const trigger = "flex size-7 items-center justify-center rounded-md transition [&_svg]:size-4";
const look = (active: boolean) =>
  cn(trigger, active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground");

function HighlightPicker({ editor, active }: { editor: Editor; active: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger title="Highlight" aria-label="Highlight" className={look(active)}>
        <Highlighter />
      </PopoverTrigger>
      <PopoverContent className="w-auto flex-row items-center gap-1.5" onCloseAutoFocus={(e) => e.preventDefault()}>
        {HIGHLIGHTS.map((h) => (
          <button
            key={h.color}
            type="button"
            title={h.name}
            aria-label={h.name}
            onClick={() => {
              editor.chain().focus().setHighlight({ color: h.color }).run();
              setOpen(false);
            }}
            className="size-6 rounded-full border transition hover:scale-110"
            style={{ backgroundColor: h.color }}
          />
        ))}
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            editor.chain().focus().unsetHighlight().run();
            setOpen(false);
          }}
        >
          None
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function LinkPicker({ editor, active }: { editor: Editor; active: boolean }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");

  function save(e: React.FormEvent) {
    e.preventDefault();
    const text = url.trim();
    if (!text) return;
    const href = /^(https?:|mailto:|tel:)/i.test(text) ? text : text.includes("@") && !text.includes("/") ? `mailto:${text}` : `https://${text}`;
    const chain = editor.chain().focus().extendMarkRange("link");
    if (editor.state.selection.empty && !active)
      chain.insertContent({ type: "text", text, marks: [{ type: "link", attrs: { href } }] }).run();
    else chain.setLink({ href }).run();
    setOpen(false);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (o) setUrl(editor.getAttributes("link").href ?? "");
        setOpen(o);
      }}
    >
      <PopoverTrigger title="Link" aria-label="Link" className={look(active)}>
        <Link2 />
      </PopoverTrigger>
      <PopoverContent className="w-80" onCloseAutoFocus={(e) => e.preventDefault()}>
        <form onSubmit={save} className="flex gap-2">
          <Input
            autoFocus
            aria-label="Address"
            placeholder="Paste a link"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button type="submit" disabled={!url.trim()}>
            Save
          </Button>
        </form>
        {active && (
          <Button
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              setOpen(false);
            }}
          >
            Remove link
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
