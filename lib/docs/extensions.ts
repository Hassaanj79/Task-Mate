import { Extension, type Editor, type Range } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import StarterKit from "@tiptap/starter-kit";
import Suggestion from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { docImageUrl } from "@/lib/docs/images";
import { mentionExtension, type MentionMember } from "@/lib/mention";
import { suggestionMenu } from "@/lib/suggestion-menu";
import { TaskImage } from "@/lib/task-image";

/** A picture kept by its path in storage; the address is looked up to show it. */
const DocImage = TaskImage.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null as string | null,
        // Always there, so a copied picture is recognized when it's pasted.
        renderHTML: (attrs: { src?: string | null }) => ({ src: attrs.src ?? "" }),
      },
    };
  },
  addNodeView() {
    return ({ node }) => {
      const img = document.createElement("img");
      img.alt = node.attrs.alt ?? "";
      if (node.attrs.path)
        void docImageUrl(node.attrs.path).then((url) => {
          if (url) img.src = url;
          else img.alt = "This picture can't be shown";
        });
      else if (/^https?:/.test(node.attrs.src ?? "")) img.src = node.attrs.src;
      return { dom: img };
    };
  },
});

export const HIGHLIGHTS = [
  { name: "Yellow", color: "#fde68a" },
  { name: "Green", color: "#bbf7d0" },
  { name: "Blue", color: "#bfdbfe" },
  { name: "Pink", color: "#fbcfe8" },
  { name: "Orange", color: "#fed7aa" },
];

type Command = { name: string; words: string; hint?: string; run: (editor: Editor, range: Range) => void };

const COMMANDS: Command[] = [
  { name: "Large heading", hint: "#", words: "h1 title", run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
  { name: "Medium heading", hint: "##", words: "h2", run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
  { name: "Small heading", hint: "###", words: "h3", run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
  { name: "Text", words: "paragraph normal", run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { name: "Checklist", hint: "[ ]", words: "todo task checkbox", run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { name: "Bulleted list", hint: "-", words: "bullet unordered", run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { name: "Numbered list", hint: "1.", words: "ordered", run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { name: "Table", words: "grid rows columns", run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { name: "Quote", hint: ">", words: "blockquote", run: (e, r) => e.chain().focus().deleteRange(r).setBlockquote().run() },
  { name: "Code block", hint: "```", words: "code", run: (e, r) => e.chain().focus().deleteRange(r).setCodeBlock().run() },
  { name: "Divider", hint: "---", words: "line rule separator", run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
];

/** "/" at the start of a word opens the menu of blocks. */
const slashMenu = (addImage: () => void) =>
  Extension.create({
    name: "slashMenu",
    addProseMirrorPlugins() {
      const all: Command[] = [
        ...COMMANDS,
        {
          name: "Image",
          words: "picture photo upload",
          run: (e, r) => {
            e.chain().focus().deleteRange(r).run();
            addImage();
          },
        },
      ];
      return [
        Suggestion<Command, Command>({
          pluginKey: new PluginKey("slashMenu"),
          editor: this.editor,
          char: "/",
          allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
          items: ({ query }) => {
            const q = query.toLowerCase();
            return all.filter((c) => `${c.name} ${c.words}`.toLowerCase().includes(q));
          },
          command: ({ editor, range, props }) => props.run(editor, range),
          render: () => suggestionMenu<Command>((c) => ({ label: c.name, hint: c.hint })),
        }),
      ];
    },
  });

/** Everything a document can contain, to show it. */
export const docExtensions = (people: MentionMember[], onMention?: (id: string) => void) => [
  StarterKit.configure({
    // Live editing has its own undo, which leaves other people's changes alone.
    undoRedo: false,
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: true, defaultProtocol: "https" },
  }),
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: true } }),
  Highlight.configure({ multicolor: true }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  DocImage,
  mentionExtension(people, onMention),
];

export const editingExtensions = (addImage: () => void) => [slashMenu(addImage)];
