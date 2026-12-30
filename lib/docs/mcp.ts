import "server-only";
import { z } from "zod";
import type { ApiContext } from "@/lib/api/auth";
import { invalid, notFound } from "@/lib/api/errors";
import { getMe, getProject, must } from "@/lib/api/service";
import type { AddTool } from "@/lib/crm/mcp";
import { docContent, docFromMarkdown, docMarkdown, openDoc, reviseDoc } from "@/lib/docs/markdown";
import { excerptOf } from "@/lib/docs/sync";
import { docTitle } from "@/lib/docs/types";

// Documents for the MCP server. People may be writing in one at the same time,
// so a change is saved the way the editor saves its own (lib/docs/sync.ts):
// as a small change that merges with theirs.

/** How much of a document one answer carries. */
const PART = 60_000;

const id = z.uuid();
const FORMAT =
  "Markdown: headings (three levels), lists, - [ ] checklists, tables, quotes, code, links, <u>underline</u>, <mark>highlight</mark>. New pictures become links.";

export function addDocTools(tool: AddTool, ctx: ApiContext) {
  const link = async () => {
    const { workspace } = await getMe(ctx);
    return (doc: string) => `${ctx.origin}/${workspace.slug}/docs/${doc}`;
  };

  tool(
    "read",
    "list_docs",
    "Documents and the pages inside them, last changed first: titles and places, not the text. A page has a parent_id.",
    {
      search: z.string().trim().min(1).max(100).optional().describe("Words in the title."),
      project_id: id.optional(),
      limit: z.number().int().min(1).max(100).default(50),
      offset: z.number().int().min(0).default(0),
    },
    async ({ search, project_id, limit, offset }) => {
      let query = ctx.db
        .from("docs")
        .select("id, title, parent_id, project_id, updated_at")
        .eq("org_id", ctx.orgId)
        .is("archived_at", null);
      if (project_id) query = query.eq("project_id", project_id);
      if (search) query = query.ilike("title", `%${search.replace(/[\\%_]/g, "\\$&")}%`);
      const [rows, url] = await Promise.all([
        query.order("updated_at", { ascending: false }).order("id").range(offset, offset + limit),
        link(),
      ]);
      const found = must(rows);
      return {
        data: found.slice(0, limit).map((d) => ({ ...d, title: docTitle(d), url: url(d.id) })),
        next_offset: found.length > limit ? offset + limit : null,
      };
    },
  );

  const find = async (doc: string) => {
    const [row] = must(
      await ctx.db
        .from("docs")
        .select("id, title, icon, parent_id, project_id, updated_at")
        .eq("org_id", ctx.orgId)
        .eq("id", doc)
        .is("archived_at", null)
        .limit(1),
    );
    if (!row) throw notFound("Document");
    return row;
  };
  /** The text as of the last change, and that change's number. */
  const open = async (doc: string) => {
    const updates: Uint8Array[] = [];
    let seq = 0;
    for (let more = true; more; ) {
      const rows = must(
        await ctx.db.from("doc_updates").select("seq, data").eq("doc_id", doc).gt("seq", seq).order("seq").limit(200),
      );
      updates.push(...rows.map((r) => Buffer.from(r.data, "base64")));
      seq = rows.at(-1)?.seq ?? seq;
      more = rows.length === 200;
    }
    return { ydoc: openDoc(updates), seq };
  };
  /** Has those who have it open read the change now. Without it they find it within a minute. */
  const announce = async (doc: string, seq: number) => {
    const channel = ctx.db.channel(`doc:${doc}`, { config: { private: true } });
    try {
      await channel.httpSend("change", { seq }, { timeout: 3000 });
    } catch (e) {
      console.error("mcp: can't announce a document's change:", e instanceof Error ? e.message : e);
    }
    await ctx.db.removeChannel(channel);
  };

  tool(
    "read",
    "get_doc",
    "One document's text as Markdown, with the pages directly inside it. A long one comes in parts: ask again with offset set to next_offset. Links to image:… and mention:… are its pictures and tagged people.",
    { doc_id: id, offset: z.number().int().min(0).default(0) },
    async ({ doc_id, offset }) => {
      const doc = await find(doc_id);
      const [{ ydoc, seq }, pages, url] = await Promise.all([
        open(doc_id),
        ctx.db.from("docs").select("id, title").eq("org_id", ctx.orgId).eq("parent_id", doc_id).is("archived_at", null).order("created_at"),
        link(),
      ]);
      const text = docMarkdown(ydoc);
      const end = offset + PART;
      return {
        id: doc.id,
        title: docTitle(doc),
        parent_id: doc.parent_id,
        project_id: doc.project_id,
        updated_at: doc.updated_at,
        url: url(doc.id),
        pages: must(pages).map((p) => ({ id: p.id, title: docTitle(p) })),
        version: seq,
        text: text.slice(offset, end),
        next_offset: end < text.length ? end : null,
      };
    },
  );

  tool(
    "write",
    "update_doc",
    "Change a document's title or text. Read it with get_doc first. For the text give one of: edits, to change parts (best: the rest stays exactly as it is); append, to add to the end; or text, to replace it all, with the version from get_doc. Earlier versions are kept in the document's history in the app.",
    {
      doc_id: id,
      title: z.string().trim().min(1).max(300).optional(),
      edits: z
        .array(
          z.strictObject({
            old_text: z.string().min(1).describe("Copied exactly from get_doc, long enough to be there only once."),
            new_text: z.string().max(300_000).describe("Empty takes the old text out."),
          }),
        )
        .min(1)
        .max(50)
        .optional()
        .describe("Made in order; all of them or none."),
      append: z.string().trim().min(1).max(300_000).optional().describe(FORMAT),
      text: z.string().trim().min(1).max(300_000).optional().describe(`The whole new text. ${FORMAT} Keep its image: and mention: links to keep those.`),
      version: z.number().int().min(0).optional().describe("Needed with text."),
    },
    async ({ doc_id, title, edits, append, text, version }) => {
      const ways = [edits, append, text].filter((w) => w !== undefined).length;
      if (ways > 1) throw invalid("Give only one of edits, append and text.");
      if (!ways && title === undefined) throw invalid("Give a title, edits, append or text.");
      if (text !== undefined && version === undefined) throw invalid("Give the version from get_doc with text.");
      const doc = await find(doc_id);
      const url = (await link())(doc_id);

      const opened = ways ? await open(doc_id) : null;
      let changed = false;
      let seq = opened?.seq;
      if (opened) {
        if (text !== undefined && version !== opened.seq)
          throw invalid("Someone changed the document since that version. Read it again with get_doc.");
        let next = text ?? docMarkdown(opened.ydoc);
        if (append) next += `\n\n<!-- -->\n\n${append}`;
        for (const { old_text, new_text } of edits ?? []) {
          const at = next.indexOf(old_text);
          if (at < 0) throw invalid(`This isn't in the document: "${old_text.slice(0, 100)}". Nothing was changed.`);
          if (next.indexOf(old_text, at + 1) >= 0)
            throw invalid(`This is in the document more than once: "${old_text.slice(0, 100)}". Nothing was changed.`);
          next = next.slice(0, at) + new_text + next.slice(at + old_text.length);
        }
        const update = reviseDoc(opened.ydoc, next);
        if (update) {
          const save = async (ydoc: typeof opened.ydoc, base: number, data: Uint8Array | null) => {
            const content = docContent(ydoc);
            const [saved] = must(
              await ctx.db.rpc("push_doc", {
                p_doc: doc_id,
                p_base: base,
                p_data: data && Buffer.from(data).toString("base64"),
                p_content: content,
                p_excerpt: excerptOf(content),
              }),
            );
            return saved;
          };
          let saved = await save(opened.ydoc, opened.seq, update);
          changed = true;
          // Others saved in between. The change is in; the text of it all still has to be.
          for (let i = 0; i < 3 && !saved.current; i++) {
            const all = await open(doc_id);
            saved = await save(all.ydoc, all.seq, null);
          }
          seq = saved.seq;
          await announce(doc_id, seq);
        }
      }
      if (title !== undefined && title !== doc.title) {
        must(await ctx.db.rpc("rename_doc", { p_doc: doc_id, p_title: title, p_icon: doc.icon }));
        changed = true;
      }
      return { updated: changed, ...(!changed && { message: "It already said that." }), id: doc_id, ...(seq !== undefined && { version: seq }), url };
    },
  );

  tool(
    "write",
    "create_doc",
    "Create a document that people can go on editing in the app. Everyone in the workspace can open it, or in its project if it has one, unless private is true.",
    {
      title: z.string().trim().min(1).max(300),
      text: z
        .string()
        .max(300_000)
        .default("")
        .describe(
          `${FORMAT} Don't repeat the title.`,
        ),
      project_id: id.optional().describe("Puts it in this project."),
      parent_id: id.optional().describe("Makes it a page inside this document, open to the same people."),
      private: z.boolean().default(false).describe("Only its maker and the workspace's admins can open it, until it's shared in the app."),
    },
    async ({ title, text, project_id, parent_id, private: hidden }) => {
      if (parent_id && (project_id || hidden))
        throw invalid("A page follows the document it is in: leave out project_id and private.");
      // The database takes a page's workspace from its parent, so that is checked here.
      if (parent_id) {
        const [parent] = must(
          await ctx.db.from("docs").select("id").eq("org_id", ctx.orgId).eq("id", parent_id).is("archived_at", null).limit(1),
        );
        if (!parent) throw notFound("Document");
      }
      if (project_id && (await getProject(ctx, project_id)).archived) throw invalid("This project is archived.");
      // Before anything is made, so a text that can't be used leaves nothing behind.
      const { update, content } = docFromMarkdown(text);

      const url = await link();
      const doc = must(
        await ctx.db.rpc("create_doc", { p_org: ctx.orgId, p_project: project_id, p_parent: parent_id, p_title: title }),
      );
      try {
        if (hidden) must(await ctx.db.rpc("set_doc_access", { p_doc: doc, p_audience: "private", p_role: "edit" }));
        if (text.trim())
          must(
            await ctx.db.rpc("push_doc", {
              p_doc: doc,
              p_base: 0,
              p_data: Buffer.from(update).toString("base64"),
              p_content: content,
              p_excerpt: excerptOf(content),
            }),
          );
      } catch (e) {
        // Not half a document: the one just made goes again.
        await ctx.db.rpc("archive_doc", { p_doc: doc, p_archive: true });
        await ctx.db.rpc("delete_doc", { p_doc: doc });
        throw e;
      }
      return { created: true, id: doc, title, url: url(doc) };
    },
  );
}
