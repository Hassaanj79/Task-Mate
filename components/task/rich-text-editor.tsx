"use client";

import { useEditor, useEditorState, EditorContent, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import "./rich-text.css";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Quote,
  SquareCode,
  Italic,
  List,
  ListOrdered,
  Strikethrough,
  ImagePlus,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { mentionExtension, type MentionMember } from "@/lib/mention";
import { TaskImage, collectImagePaths, stripImageSrc } from "@/lib/task-image";
import {
  uploadTaskImage,
  signImagePaths,
  MAX_IMAGE_BYTES,
} from "@/lib/editor-images";

const baseClass = "tm-rich max-w-none focus:outline-none";

// Pull image files out of a paste/drop payload (covers pasted screenshots).
function imageFilesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files: File[] = [];
  for (const f of Array.from(dt.files)) {
    if (f.type.startsWith("image/")) files.push(f);
  }
  if (files.length === 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  return files;
}

export function RichTextEditor({
  value,
  editable = true,
  placeholder,
  onChange,
  className,
  mentionMembers,
  orgId,
  taskId,
  label,
  variant = "document",
  actions,
}: {
  value: JSONContent | null;
  editable?: boolean;
  placeholder?: string;
  onChange?: (json: JSONContent) => void;
  className?: string;
  mentionMembers?: MentionMember[];
  // Both required to enable inline images (path = orgId/taskId/file).
  orgId?: string;
  taskId?: string;
  /** Heading shown on the same line as the formatting buttons. */
  label?: string;
  /** "composer" is a boxed editor with the buttons underneath. */
  variant?: "document" | "composer";
  /** Composer only: shown at the right of the buttons. */
  actions?: React.ReactNode;
}) {
  const imagesEnabled = Boolean(orgId && taskId);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  // Suppress onChange while we patch signed URLs into the doc on load.
  const resolvingRef = useRef(false);

  const editor = useEditor({
    extensions: [
      StarterKit,
      ...(mentionMembers ? [mentionExtension(mentionMembers)] : []),
      ...(imagesEnabled ? [TaskImage] : []),
    ],
    content: value ?? undefined,
    editable,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn(baseClass, "min-h-6", className),
      },
      handlePaste: (_view, event) => {
        if (!imagesEnabled || !editable) return false;
        const files = imageFilesFrom(event.clipboardData);
        if (files.length === 0) return false;
        event.preventDefault();
        files.forEach((f) => void insertImage(f));
        return true;
      },
      handleDrop: (view, event) => {
        if (!imagesEnabled || !editable) return false;
        const files = imageFilesFrom(
          (event as DragEvent).dataTransfer ?? null,
        );
        if (files.length === 0) return false;
        event.preventDefault();
        const pos = view.posAtCoords({
          left: (event as DragEvent).clientX,
          top: (event as DragEvent).clientY,
        })?.pos;
        files.forEach((f) => void insertImage(f, pos));
        return true;
      },
    },
    onUpdate: ({ editor }) => {
      if (resolvingRef.current) return;
      onChange?.(stripImageSrc(editor.getJSON()));
    },
  });

  async function insertImage(file: File, at?: number) {
    if (!orgId || !taskId || !editor) return;
    if (!file.type.startsWith("image/")) return;
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error("Image too large (max 10 MB).");
      return;
    }
    setUploading((n) => n + 1);
    try {
      const { path, signedUrl } = await uploadTaskImage(file, orgId, taskId);
      const chain = editor.chain().focus();
      if (typeof at === "number") chain.setTextSelection(at);
      chain
        .insertContent({ type: "image", attrs: { src: signedUrl, path } })
        .run();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Image upload failed.");
    } finally {
      setUploading((n) => n - 1);
    }
  }

  function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    files.forEach((f) => void insertImage(f));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  useEffect(() => {
    // Without `false` this counts as an edit, and opening a task would save it.
    editor?.setEditable(editable, false);
  }, [editable, editor]);

  // On load, swap persisted storage paths for fresh signed URLs so images
  // render. This never persists (src is stripped on save) and is guarded so
  // it doesn't trigger an autosave.
  useEffect(() => {
    if (!editor || !imagesEnabled) return;
    const paths = collectImagePaths(value);
    if (paths.length === 0) return;
    let cancelled = false;
    (async () => {
      const urls = await signImagePaths(paths);
      if (cancelled || urls.size === 0) return;
      resolvingRef.current = true;
      const { state, view } = editor;
      const tr = state.tr;
      state.doc.descendants((node, pos) => {
        if (node.type.name === "image" && node.attrs.path) {
          const url = urls.get(node.attrs.path);
          if (url && url !== node.attrs.src) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: url });
          }
        }
      });
      if (tr.docChanged) view.dispatch(tr);
      resolvingRef.current = false;
    })();
    return () => {
      cancelled = true;
    };
    // Re-run when the editor is created or the task changes.
  }, [editor, imagesEnabled, value]);

  const toolbar = editor && editable && (
    <Toolbar editor={editor} compact={variant === "composer"}>
      {imagesEnabled && (
        <>
          <span className="mx-0.5 h-4 w-px bg-border" />
          <ToolbarButton
            label="Insert image"
            disabled={uploading > 0}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading > 0 ? <Loader2 className="animate-spin" /> : <ImagePlus />}
          </ToolbarButton>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={onPickFiles}
          />
        </>
      )}
    </Toolbar>
  );
  const text = editor ? (
    <div className="relative">
      {editable && placeholder && <Placeholder editor={editor} text={placeholder} />}
      <EditorContent editor={editor} />
    </div>
  ) : (
    <div className={cn(baseClass, "min-h-6 text-muted-foreground", className)}>…</div>
  );

  if (variant === "composer")
    return (
      <div className="rounded-xl border bg-card shadow-xs transition focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/15">
        <div className="max-h-60 overflow-y-auto px-3 pt-2.5">{text}</div>
        <div className="flex items-center justify-between gap-2 p-1.5">
          {toolbar || <span />}
          {actions}
        </div>
      </div>
    );

  return (
    <div className="group/editor">
      {(label || toolbar) && (
        <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {label && <h3 className="text-sm font-semibold">{label}</h3>}
          {/* Fades in while writing, without moving the text. Always there on touch screens. */}
          <div className="transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/editor:opacity-100 [@media(hover:hover)]:group-hover/editor:opacity-100">
            {toolbar}
          </div>
        </div>
      )}
      {text}
    </div>
  );
}

function Placeholder({ editor, text }: { editor: Editor; text: string }) {
  const show = useEditorState({
    editor,
    selector: ({ editor: e }) => e.isEmpty && e.state.doc.firstChild?.type.name === "paragraph",
  });
  if (!show) return null;
  return (
    <p className="pointer-events-none absolute inset-x-0 top-0 text-sm leading-[1.6] text-muted-foreground">
      {text}
    </p>
  );
}

/** Formatting buttons. `compact` leaves out headings and blocks. */
export function Toolbar({
  editor,
  compact = false,
  children,
}: {
  editor: Editor;
  compact?: boolean;
  children?: React.ReactNode;
}) {
  // Kept apart from the editor so typing only redraws the buttons.
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      bullets: e.isActive("bulletList"),
      numbers: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      block: e.isActive("codeBlock"),
    }),
  });
  const run = () => editor.chain().focus();
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5">
      {!compact && (
        <>
          <ToolbarButton label="Large heading" active={on.h1} onClick={() => run().toggleHeading({ level: 1 }).run()}>
            <Heading1 />
          </ToolbarButton>
          <ToolbarButton label="Medium heading" active={on.h2} onClick={() => run().toggleHeading({ level: 2 }).run()}>
            <Heading2 />
          </ToolbarButton>
          <ToolbarButton label="Small heading" active={on.h3} onClick={() => run().toggleHeading({ level: 3 }).run()}>
            <Heading3 />
          </ToolbarButton>
          <span className="mx-0.5 h-4 w-px bg-border" />
        </>
      )}
      <ToolbarButton label="Bold" active={on.bold} onClick={() => run().toggleBold().run()}>
        <Bold />
      </ToolbarButton>
      <ToolbarButton label="Italic" active={on.italic} onClick={() => run().toggleItalic().run()}>
        <Italic />
      </ToolbarButton>
      <ToolbarButton label="Strikethrough" active={on.strike} onClick={() => run().toggleStrike().run()}>
        <Strikethrough />
      </ToolbarButton>
      <ToolbarButton label="Bulleted list" active={on.bullets} onClick={() => run().toggleBulletList().run()}>
        <List />
      </ToolbarButton>
      <ToolbarButton label="Numbered list" active={on.numbers} onClick={() => run().toggleOrderedList().run()}>
        <ListOrdered />
      </ToolbarButton>
      {!compact && (
        <>
          <span className="mx-0.5 h-4 w-px bg-border" />
          <ToolbarButton label="Quote" active={on.quote} onClick={() => run().toggleBlockquote().run()}>
            <Quote />
          </ToolbarButton>
          <ToolbarButton label="Inline code" active={on.code} onClick={() => run().toggleCode().run()}>
            <Code />
          </ToolbarButton>
          <ToolbarButton label="Code block" active={on.block} onClick={() => run().toggleCodeBlock().run()}>
            <SquareCode />
          </ToolbarButton>
        </>
      )}
      {children}
    </div>
  );
}

export function ToolbarButton({
  label,
  active,
  onClick,
  children,
  disabled,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      // Keep the cursor and the selection in the text.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "flex size-7 items-center justify-center rounded-md transition disabled:opacity-50 [&_svg]:size-4",
        active
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
