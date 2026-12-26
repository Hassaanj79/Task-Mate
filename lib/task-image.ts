import Image from "@tiptap/extension-image";
import type { JSONContent } from "@tiptap/react";

// Image node that persists the Supabase Storage *path* (not the signed URL).
// `src` is a transient, short-lived signed URL resolved at render time and
// stripped before the document is saved (see stripImageSrc).
export const TaskImage = Image.extend({
  name: "image",
  addAttributes() {
    return {
      ...this.parent?.(),
      path: {
        default: null as string | null,
        parseHTML: (el: HTMLElement) => el.getAttribute("data-path"),
        renderHTML: (attrs: { path?: string | null }) =>
          attrs.path ? { "data-path": attrs.path } : {},
      },
    };
  },
}).configure({ inline: false, allowBase64: false });

// Walk a doc and return every storage path used by image nodes.
export function collectImagePaths(doc: JSONContent | null): string[] {
  const paths: string[] = [];
  const visit = (node?: JSONContent) => {
    if (!node) return;
    if (node.type === "image" && node.attrs?.path) {
      paths.push(node.attrs.path as string);
    }
    node.content?.forEach(visit);
  };
  visit(doc ?? undefined);
  return paths;
}

// Remove transient signed-URL `src` from image nodes, keeping only `path`.
// Used before persisting so the DB never stores an expiring, token-bearing URL.
//
// Every attrs object is copied too: the editor's have no prototype, and server
// actions silently drop those, which lost the name and id of each @mention.
export function stripImageSrc(doc: JSONContent): JSONContent {
  const clone = (node: JSONContent): JSONContent => {
    const next: JSONContent = { ...node };
    if (next.attrs) next.attrs = { ...next.attrs };
    if (next.type === "image") delete next.attrs?.src;
    if (next.marks) {
      next.marks = next.marks.map((mark) =>
        mark.attrs ? { ...mark, attrs: { ...mark.attrs } } : mark,
      );
    }
    if (next.content) next.content = next.content.map(clone);
    return next;
  };
  return clone(doc);
}
