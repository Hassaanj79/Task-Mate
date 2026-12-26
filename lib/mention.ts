import Mention from "@tiptap/extension-mention";
import { mergeAttributes } from "@tiptap/core";
import { suggestionMenu } from "@/lib/suggestion-menu";

export type MentionMember = { id: string; label: string };

const popupOpen = () => document.querySelector("[data-mention-popup]") !== null;

/**
 * For a dialog that holds an editor: picking a name, or pressing Escape to
 * dismiss the list of names, mustn't close the dialog.
 */
export const mentionSafeDialog = {
  onEscapeKeyDown: (e: Event) => {
    if (popupOpen()) e.preventDefault();
  },
  onPointerDownOutside: (e: CustomEvent<{ originalEvent: PointerEvent }>) => {
    const target = e.detail.originalEvent.target;
    if (target instanceof Element && target.closest("[data-mention-popup]")) e.preventDefault();
  },
};

// Tiptap Mention with a lightweight vanilla popup (no tippy dependency).
export function mentionExtension(members: MentionMember[], onPick?: (id: string) => void) {
  const labelFor = (attrs: { id?: string | null; label?: string | null }) =>
    attrs.label ??
    members.find((m) => m.id === attrs.id)?.label ??
    attrs.id ??
    "someone";

  return Mention.configure({
    HTMLAttributes: { class: "tm-mention" },
    // Render "@Name", falling back to a members lookup for older nodes that
    // were saved without a label attr.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    renderHTML: ({ options, node }: any) => [
      "span",
      mergeAttributes({ "data-type": "mention" }, options.HTMLAttributes),
      `@${labelFor(node.attrs)}`,
    ],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    renderText: ({ node }: any) => `@${labelFor(node.attrs)}`,
    suggestion: {
      char: "@",
      items: ({ query }: { query: string }) =>
        members
          .filter((m) => m.label.toLowerCase().includes(query.toLowerCase()))
          .slice(0, 6),
      // Overriding `suggestion` drops Mention's built-in command, so the node
      // would be inserted with no `label` attr (renders "@null"). Re-supply it.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      command: ({ editor, range, props }: any) => {
        editor
          .chain()
          .focus()
          .insertContentAt(range, [
            { type: "mention", attrs: { id: props.id, label: props.label } },
            { type: "text", text: " " },
          ])
          .run();
        onPick?.(props.id);
      },
      render: () => suggestionMenu<MentionMember>((m) => ({ label: m.label })),
    },
  });
}

// Pull mentioned profile ids out of a Tiptap document.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function extractMentionIds(doc: any): string[] {
  const ids = new Set<string>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function walk(node: any) {
    if (!node) return;
    if (node.type === "mention" && node.attrs?.id) ids.add(node.attrs.id);
    if (Array.isArray(node.content)) node.content.forEach(walk);
  }
  walk(doc);
  return [...ids];
}
