import "server-only";
import { z } from "zod";
import type { ApiContext } from "@/lib/api/auth";
import { invalid, notFound } from "@/lib/api/errors";
import { getMe, getProject, must } from "@/lib/api/service";
import type { AddTool } from "@/lib/crm/mcp";
import { docFromMarkdown } from "@/lib/docs/markdown";
import { excerptOf } from "@/lib/docs/sync";
import { docTitle } from "@/lib/docs/types";

// Documents for the MCP server: finding and creating them. What is in them
// can't be read or changed through it.

const id = z.uuid();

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

  tool(
    "write",
    "create_doc",
    "Create a document that people can go on editing in the app. Everyone in the workspace can open it, or in its project if it has one, unless private is true. Give the whole text at once: it can't be changed from here afterwards.",
    {
      title: z.string().trim().min(1).max(300),
      text: z
        .string()
        .max(300_000)
        .default("")
        .describe(
          "Markdown: headings (three levels), lists, - [ ] checklists, tables, quotes, code, links. Don't repeat the title. Pictures become links.",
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
