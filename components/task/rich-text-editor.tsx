"use client";

import { useEditor, EditorContent, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  Bold,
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

const baseClass =
  "prose prose-sm dark:prose-invert max-w-none focus:outline-none [&_p]:my-1.5 [&_ul]:my-1.5 [&_ol]:my-1.5 [&_img]:rounded-md [&_img]:border [&_img]:my-2 [&_img]:max-h-[480px]";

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
        class: cn(baseClass, "min-h-[2rem]", className),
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

  if (!editor) {
    return <div className={cn(baseClass, "text-muted-foreground", className)}>…</div>;
  }

  return (
    <div>
      {editable && (
        <div className="mb-2 flex flex-wrap items-center gap-1 rounded-md border bg-muted/40 p-1">
          <ToolbarButton
            active={editor.isActive("bold")}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Bold className="size-4" />
          </ToolbarButton>
          <ToolbarButton
            active={editor.isActive("italic")}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Italic className="size-4" />
          </ToolbarButton>
          <ToolbarButton
            active={editor.isActive("strike")}
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <Strikethrough className="size-4" />
          </ToolbarButton>
          <ToolbarButton
            active={editor.isActive("bulletList")}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <List className="size-4" />
          </ToolbarButton>
          <ToolbarButton
            active={editor.isActive("orderedList")}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered className="size-4" />
          </ToolbarButton>
          {imagesEnabled && (
            <>
              <span className="mx-0.5 h-5 w-px bg-border" />
              <ToolbarButton
                active={false}
                disabled={uploading > 0}
                onClick={() => fileInputRef.current?.click()}
                title="Insert image"
              >
                {uploading > 0 ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ImagePlus className="size-4" />
                )}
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
        </div>
      )}
      {editable && placeholder && editor.isEmpty && (
        <p className="pointer-events-none -mb-7 text-sm text-muted-foreground">
          {placeholder}
        </p>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}

function ToolbarButton({
  active,
  onClick,
  children,
  disabled,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        "flex size-7 items-center justify-center rounded transition disabled:opacity-50",
        active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
