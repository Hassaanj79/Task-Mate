import "server-only";
import { z } from "zod";
import type { ApiContext } from "@/lib/api/auth";
import { invalid, notFound } from "@/lib/api/errors";
import { getMe, must } from "@/lib/api/service";
import type { AddTool } from "@/lib/crm/mcp";
import { handoffBrief, handoffPath, LINK_HOURS } from "@/lib/design/handoff";
import { logoKey, logosIn } from "@/lib/design/html";
import { COLOR, FIGMA, KIND_IDS, MAX_HTML, type BrandChanges, type Design } from "@/lib/design/types";

// The brand and the design library for the MCP server (migration 0073). What is
// saved here starts as a draft: only a person approves a design, in the app.

/** How much of a page one answer carries. */
const PART = 60_000;
/** An SVG logo up to this size comes as it is, to look at and learn from. */
const SMALL_SVG = 20_000;

const text = z.string().trim().max(10_000);
const use = z.string().trim().max(500).default("").describe("What it is for.");
const name = z.string().trim().min(1).max(100);
const id = z.uuid();
const kind = z.enum(KIND_IDS);
const figma = z.string().trim().max(2000).regex(FIGMA, "Give a link to figma.com.");

const LIST = "id, title, kind, status, notes, figma_url, image_path, version, approved_version, updated_at";
type Listed = Omit<Design, "org_id" | "created_by" | "updated_by" | "created_at">;

export function addDesignTools(tool: AddTool, ctx: ApiContext) {
  const files = ctx.db.storage.from("design-files");
  const link = async () => {
    const { workspace } = await getMe(ctx);
    return (design: string) => `${ctx.origin}/${workspace.slug}/design/${design}`;
  };
  const signed = async (path: string) => (await files.createSignedUrl(path, 3600)).data?.signedUrl ?? null;
  const shape = (d: Listed, url: (id: string) => string) => ({
    id: d.id,
    title: d.title,
    kind: d.kind,
    status: d.status,
    notes: d.notes,
    figma_url: d.figma_url,
    has_picture: !!d.image_path,
    latest_version: d.version || null,
    approved_version: d.approved_version,
    updated_at: d.updated_at,
    url: url(d.id),
  });
  const brandRow = async () => must(await ctx.db.from("brands").select("*").eq("org_id", ctx.orgId).limit(1))[0];
  const findDesign = async (design: string) => {
    const [row] = must(await ctx.db.from("designs").select(LIST).eq("org_id", ctx.orgId).eq("id", design).limit(1));
    if (!row) throw notFound("Design");
    return row as unknown as Listed;
  };

  tool(
    "read",
    "get_brand",
    "The workspace's brand: what it's about, tone of voice, layout, dos and don'ts, colors, fonts and logos, with its approved designs. Read this before designing anything for the workspace, then read one to three of the approved designs closest to the task with get_design and match them.",
    {},
    async () => {
      const [brand, url, approved] = await Promise.all([
        brandRow(),
        link(),
        ctx.db.from("designs").select(LIST).eq("org_id", ctx.orgId).eq("status", "approved").order("updated_at", { ascending: false }).limit(50),
      ]);
      const logos = await Promise.all(
        (brand?.logos ?? []).map(async (l) => {
          const file = l.path.endsWith(".svg") ? (await files.download(l.path)).data : null;
          const svg = file && file.size <= SMALL_SVG ? await file.text() : undefined;
          return { name: l.name, use: l.use, src: `logo:${l.name}`, ...(svg ? { svg } : { view_url: await signed(l.path) }) };
        }),
      );
      return {
        filled_in: !!brand,
        about: brand?.about ?? "",
        voice: brand?.voice ?? "",
        layout: brand?.layout ?? "",
        rules: brand?.rules ?? "",
        colors: brand?.colors ?? [],
        fonts: brand?.fonts ?? [],
        logos,
        logos_in_designs: 'Write <img src="logo:NAME"> to show a logo. A view_url ends after an hour: never put it in a design.',
        approved_designs: (must(approved) as unknown as Listed[]).map((d) => shape(d, url)),
      };
    },
  );
  tool(
    "read",
    "list_designs",
    "Designs in the library, last changed first. Only approved ones show how the brand should look; old ones are no longer followed.",
    {
      status: z.enum(["draft", "approved", "old"]).optional(),
      kind: kind.optional(),
      search: z.string().trim().min(1).max(100).optional().describe("Words in the title."),
      limit: z.number().int().min(1).max(100).default(50),
      offset: z.number().int().min(0).default(0),
    },
    async ({ status, kind, search, limit, offset }) => {
      let query = ctx.db.from("designs").select(LIST).eq("org_id", ctx.orgId);
      if (status) query = query.eq("status", status);
      if (kind) query = query.eq("kind", kind);
      if (search) query = query.ilike("title", `%${search.replace(/[\\%_]/g, "\\$&")}%`);
      const [rows, url] = await Promise.all([
        query.order("updated_at", { ascending: false }).order("id").range(offset, offset + limit - 1),
        link(),
      ]);
      return { data: (must(rows) as unknown as Listed[]).map((d) => shape(d, url)) };
    },
  );
  tool(
    "read",
    "get_design",
    "One design with its HTML: the approved version, or else the latest. A long page comes in parts: ask again with offset set to next_offset.",
    {
      design_id: id,
      version: z.number().int().min(1).optional(),
      offset: z.number().int().min(0).default(0),
    },
    async ({ design_id, version, offset }) => {
      const [design, url] = await Promise.all([findDesign(design_id), link()]);
      const number = version ?? design.approved_version ?? design.version;
      const [page] = number
        ? must(await ctx.db.from("design_versions").select("number, html, note, created_at").eq("design_id", design_id).eq("number", number).limit(1))
        : [];
      if (version && !page) throw notFound("Version");
      const end = offset + PART;
      return {
        ...shape(design, url),
        picture_url: design.image_path && (await signed(design.image_path)),
        version: page?.number ?? null,
        version_note: page?.note ?? null,
        html: page?.html.slice(offset, end) ?? null,
        next_offset: page && end < page.html.length ? end : null,
      };
    },
  );

  tool(
    "read",
    "get_handoff",
    "Everything needed to build a saved design in a codebase: instructions, and a link to a zip with the page, its pictures, the logos and the brand's colors and fonts as files. Start here when asked to build, implement or code a design. Uses the approved version, or else the latest.",
    { design_id: id, version: z.number().int().min(1).optional() },
    async ({ design_id, version }) => {
      const design = await findDesign(design_id);
      const number = version ?? design.approved_version ?? design.version;
      const handoff = await handoffBrief(ctx.db, design_id, number, ctx.origin);
      if (!handoff) throw notFound("Version");
      return {
        title: handoff.title,
        version: number || null,
        approved: handoff.approved,
        download_url: ctx.origin + handoffPath(design_id, number, ctx.userId),
        download: `Download the zip with curl -fL and unzip it outside the project's source code. The link works for ${LINK_HOURS} hours for anyone who has it, so don't put it in code or commits. If you can't download files, read the page with get_design.`,
        handoff_md: handoff.brief,
      };
    },
  );

  tool(
    "write",
    "save_design",
    "Save a design to the library: a new one, or with design_id a new version of one. It is a draft until a person approves it in the app.",
    {
      design_id: id.optional().describe("Adds a version to this design. Other fields that are given replace what it has."),
      title: z.string().trim().min(1).max(200).optional().describe("Needed for a new design."),
      kind: kind.optional(),
      notes: text.optional().describe("What it is for and what was decided."),
      html: z
        .string()
        .min(1)
        .max(MAX_HTML)
        .optional()
        .describe('A whole page in one file, with its CSS and scripts inside. Show logos with <img src="logo:NAME">.'),
      figma_url: figma.optional(),
      version_note: z.string().trim().max(1000).optional().describe("What is new in this version."),
    },
    async ({ design_id, title, kind, notes, html, figma_url, version_note }) => {
      if (html && Buffer.byteLength(html) > MAX_HTML) throw invalid("The page is too large (2 MB at most).");
      const url = await link();
      let design = design_id;
      let version: number | null = null;
      if (design) {
        await findDesign(design);
        const changes = Object.fromEntries(Object.entries({ title, kind, notes, figma_url }).filter(([, v]) => v !== undefined));
        if (!html && !Object.keys(changes).length) throw invalid("Give html or something to change.");
        if (Object.keys(changes).length) must(await ctx.db.rpc("update_design", { p_design: design, p_changes: changes }));
        if (html) version = must(await ctx.db.rpc("add_design_version", { p_design: design, p_html: html, p_note: version_note }));
      } else {
        if (!title) throw invalid("Give a title.");
        if (!html && !figma_url) throw invalid("Give html or figma_url.");
        design = must(
          await ctx.db.rpc("create_design", {
            p_org: ctx.orgId,
            p_title: title,
            p_kind: kind,
            p_notes: notes,
            p_html: html,
            p_note: version_note,
            p_figma: figma_url,
          }),
        );
        version = html ? 1 : null;
      }
      const wanted = html ? logosIn(html) : [];
      const known = wanted.length ? ((await brandRow())?.logos ?? []).map((l) => logoKey(l.name)) : [];
      const missing = wanted.filter((l) => !known.includes(l));
      return {
        saved: true,
        id: design,
        version,
        url: url(design),
        ...(missing.length && { warning: `The brand has no logo called ${missing.join(", ")}. See get_brand.` }),
      };
    },
  );
  tool(
    "write",
    "update_brand",
    "Change the workspace's brand, which every later design follows: only when asked to. Only the fields you send are changed. colors and fonts replace the whole list, so send all of them. Logos are uploaded in the app.",
    {
      about: text.optional().describe("What the business does and for whom."),
      voice: text.optional().describe("Tone of voice, with examples."),
      layout: text.optional().describe("Spacing, corners, shadows, grids, buttons, icons and pictures."),
      rules: text.optional().describe("Dos and don'ts."),
      colors: z
        .array(z.strictObject({ name, value: z.string().trim().max(100).regex(COLOR, "Give a CSS color, such as #de4e34."), use }))
        .max(100)
        .optional(),
      fonts: z.array(z.strictObject({ name, use })).max(30).optional(),
    },
    async (changes: BrandChanges) => {
      if (!Object.keys(changes).length) throw invalid("Give something to change.");
      const { workspace } = await getMe(ctx);
      must(await ctx.db.rpc("save_brand", { p_org: ctx.orgId, p_changes: changes }));
      return { saved: true, url: `${ctx.origin}/${workspace.slug}/design/brand` };
    },
  );
}
