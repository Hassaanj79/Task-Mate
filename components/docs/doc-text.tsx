"use client";

import { useState } from "react";
import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import { docExtensions } from "@/lib/docs/extensions";
import type { MentionMember } from "@/lib/mention";
import { cn } from "@/lib/utils";
import "@/components/task/rich-text.css";
import "./doc.css";

export const docClass = "tm-rich tm-doc max-w-none focus:outline-none";

/** A document's text, to read. */
export function DocText({
  content,
  people = [],
  className,
}: {
  content: JSONContent | null;
  people?: MentionMember[];
  className?: string;
}) {
  const [extensions] = useState(() => docExtensions(people));
  const editor = useEditor({
    extensions,
    content: content ?? undefined,
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { class: cn(docClass, className) } },
  });
  return <EditorContent editor={editor} />;
}
