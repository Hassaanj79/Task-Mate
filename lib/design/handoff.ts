import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { strToU8, zipSync, type Zippable } from "fflate";
import type { Database } from "@/lib/database.types";
import { logoKey, withLogos } from "@/lib/design/html";
import { COLOR, KINDS, type Brand } from "@/lib/design/types";

// Hands a design to whoever builds it: a zip with the page, its pictures and
// logos as files, the brand's colors and fonts, and HANDOFF.md, which says how
// to build it. A coding agent gets it through a link that needs no sign-in.

type Db = SupabaseClient<Database>;
export const LINK_HOURS = 24;

// ---- The link ----

type Link = { design: string; version: number; user: string; until: number };
const sign = (body: string) => createHmac("sha256", process.env.SUPABASE_JWT_SECRET!).update(`design-handoff.${body}`).digest();

/** A link to the package, for a day. It reads as `user`, so it also ends when they lose access. */
export function handoffPath(design: string, version: number, user: string) {
  const link: Link = { design, version, user, until: Date.now() + LINK_HOURS * 3_600_000 };
  const body = Buffer.from(JSON.stringify(link)).toString("base64url");
  return `/api/design/handoff/${body}.${sign(body).toString("base64url")}`;
}

/** What a link is for; null when we didn't make it. */
export function readLink(token: string): Link | null {
  const [body, signature, more] = token.split(".");
  if (!process.env.SUPABASE_JWT_SECRET || !signature || more !== undefined) return null;
  const [given, right] = [Buffer.from(signature, "base64url"), sign(body)];
  if (given.length !== right.length || !timingSafeEqual(given, right)) return null;
  return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
}

// ---- The package ----

const slug = (text: string, or: string) =>
  text.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || or;
/** Gives every name once: main, main-2, main-3. */
function names() {
  const used = new Set<string>();
  return (name: string) => {
    let free = name;
    for (let n = 2; used.has(free); n++) free = `${name}-${n}`;
    used.add(free);
    return free;
  };
}
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const cell = (text: string) => oneLine(text).replace(/\|/g, "\\|");

const TYPES: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif", "image/svg+xml": "svg",
  "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf", "font/otf": "otf",
  "application/font-woff2": "woff2", "application/font-woff": "woff", "application/x-font-woff": "woff",
};

/** Turns pictures and fonts written into the page into files. */
function takeOut(html: string) {
  const files = new Map<string, { name: string; data: Uint8Array }>();
  const page = html.replace(/data:([a-z]+\/[a-z0-9.+-]+)(?:;[a-z0-9=-]+)*;base64,([a-z0-9+/=]{200,})/gi, (all, type: string, data: string) => {
    const ext = TYPES[type.toLowerCase()];
    if (!ext) return all;
    let file = files.get(all);
    if (!file) files.set(all, (file = { name: `assets/${type.startsWith("image") ? "picture" : "font"}-${files.size + 1}.${ext}`, data: Buffer.from(data, "base64") }));
    return file.name;
  });
  return { page, files: [...files.values()] };
}

/** The brand's colors and fonts as CSS variables. */
function tokens(brand: Brand | null) {
  const name = names();
  const note = (use: string) => (use ? ` /* ${oneLine(use).replace(/\*\//g, "")} */` : "");
  const lines = [
    ...(brand?.colors ?? []).filter((c) => COLOR.test(c.value.trim())).map((c) => `  --${name(`color-${slug(c.name, "x")}`)}: ${c.value.trim()};${note(c.use)}`),
    ...(brand?.fonts ?? []).map((f) => `  --${name(`font-${slug(f.name, "x")}`)}: "${oneLine(f.name).replace(/["\\{};]/g, "")}";${note(f.use)}`),
  ];
  return lines.length ? `:root {\n${lines.join("\n")}\n}\n` : null;
}

/**
 * Everything about one version of a design, read as `db`; null when it isn't
 * there for them. `version` 0 is a design without a page.
 */
async function gather(db: Db, id: string, version: number, origin: string) {
  const [{ data: design }, { data: versions }] = await Promise.all([
    db.from("designs").select("*").eq("id", id).maybeSingle(),
    db.from("design_versions").select("number, note").eq("design_id", id).order("number", { ascending: false }),
  ]);
  if (!design || (version && !versions?.some((v) => v.number === version))) return null;
  const [{ data: brand }, { data: org }] = await Promise.all([
    db.from("brands").select("*").eq("org_id", design.org_id).maybeSingle(),
    db.from("organizations").select("slug").eq("id", design.org_id).maybeSingle(),
  ]);
  const name = names();
  const logos = (brand?.logos ?? []).map((l) => ({
    ...l,
    file: `logos/${name(slug(l.name, "logo"))}.${/\.([a-z0-9]+)$/.exec(l.path)?.[1] ?? "png"}`,
  }));
  return {
    design,
    version,
    approved: design.status === "approved" && (!version || design.approved_version === version),
    notes: (versions ?? []).filter((v) => v.number <= version && v.note),
    brand,
    logos,
    css: tokens(brand),
    picture: design.image_path && `picture.${/\.([a-z0-9]+)$/.exec(design.image_path)?.[1] ?? "png"}`,
    url: org && `${origin}/${org.slug}/design/${id}`,
  };
}
type Gathered = NonNullable<Awaited<ReturnType<typeof gather>>>;

function brief({ design, version, approved, notes, brand, logos, css, picture, url }: Gathered) {
  const section = (title: string, text: string | null | undefined | false) => text && `## ${title}\n\n${text.trim()}`;
  const source = version ? "`design.html`" : picture ? `\`${picture}\`` : "the Figma file";
  return [
    `# ${oneLine(design.title)}`,
    [
      `Type: ${KINDS[design.kind]}.${version ? ` Version ${version}.` : ""}`,
      approved ? "Approved." : "**Not approved yet: say so before you build it, in case it still changes.**",
      url && `In Task Mate: ${url}`,
      design.figma_url && `Figma: ${design.figma_url}`,
    ]
      .filter(Boolean)
      .join("\n"),
    section(
      "Files",
      [
        version && "- `design.html`: the design. Open it in a browser. It is the reference for how the result looks and what it says.",
        picture && `- \`${picture}\`: a picture of the design.`,
        css && "- `tokens.css`: the brand's colors and fonts as CSS variables.",
        logos.length > 0 && "- `logos/`: the brand's logos. Use these files; never redraw a logo.",
        version && "- `assets/`: pictures and fonts of the page, if it has any.",
      ]
        .filter(Boolean)
        .join("\n"),
    ),
    section(
      "How to build it",
      `1. Look at ${source} first${version ? ", at 390, 768 and 1440 pixels wide if you can take screenshots" : ""}.
2. Look at the project you're building in: its framework, styling, components, routes and rules for agents. Build with those. ${version ? "Don't paste `design.html` in or add a second way of styling." : ""}
3. Map the colors and fonts to the project's own theme. Add only what's missing.
4. Match the design: layout, spacing, type sizes, colors, wording and order. Don't add, drop or reword anything.
5. Copy the logos and pictures you use into the project, where it keeps such files.
6. Connect links, buttons and forms to what the project already has. Where nothing fits, or a value is a stand-in such as "[price]", don't make something up: leave it easy to find and list it at the end.
7. Give links, buttons and fields hover, focus and disabled states, and forms their loading, empty and error states, even where the design doesn't show them.`,
    ),
    section(
      "Done when",
      `- It looks like the design next to it at 390, 768 and 1440 pixels wide, with nothing cut off or scrolling sideways.
- It works with the keyboard, pictures have alt text and text is easy to read.
- The project's own checks (types, lint, tests, build) pass and the browser console has no errors.
- You reported what differs from the design and why, and what still needs a decision.`,
    ),
    section("What it's for", design.notes),
    section("What changed in each version", notes.map((v) => `- Version ${v.number}: ${oneLine(v.note)}`).join("\n")),
    section("The business", brand?.about),
    section("Tone of voice", brand?.voice),
    section("Layout", brand?.layout),
    section("Dos and don'ts", brand?.rules),
    section(
      "Colors",
      !!brand?.colors.length && ["| Name | Value | For |", "|---|---|---|", ...brand.colors.map((c) => `| ${cell(c.name)} | ${cell(c.value)} | ${cell(c.use)} |`)].join("\n"),
    ),
    section("Fonts", brand?.fonts.map((f) => `- ${oneLine(f.name)}${f.use && `: ${oneLine(f.use)}`}`).join("\n")),
    section("Logos", logos.map((l) => `- \`${l.file}\`: ${oneLine(l.name)}${l.use && `, ${oneLine(l.use)}`}`).join("\n")),
  ]
    .filter(Boolean)
    .join("\n\n")
    .concat("\n");
}

export async function handoffBrief(db: Db, id: string, version: number, origin: string) {
  const all = await gather(db, id, version, origin);
  return all && { title: all.design.title, approved: all.approved, brief: brief(all) };
}

/** The zip, with everything in one folder. */
export async function handoffZip(db: Db, id: string, version: number, origin: string) {
  const all = await gather(db, id, version, origin);
  if (!all) return null;
  const bucket = db.storage.from("design-files");
  const get = async (path: string) => {
    const { data } = await bucket.download(path);
    return data && new Uint8Array(await data.arrayBuffer());
  };
  const [page, picture, ...logos] = await Promise.all([
    version ? db.from("design_versions").select("html").eq("design_id", id).eq("number", version).single() : null,
    all.design.image_path ? get(all.design.image_path) : null,
    ...all.logos.map((l) => get(l.path)),
  ]);
  if (page?.error) throw page.error;
  // The brief only speaks of what is there.
  const there = all.logos.filter((_, i) => logos[i]);
  const files: Zippable = {
    "HANDOFF.md": strToU8(brief({ ...all, logos: there, picture: picture && all.picture })),
    ...(all.css && { "tokens.css": strToU8(all.css) }),
    ...(picture && all.picture && { [all.picture]: picture }),
  };
  all.logos.forEach((l, i) => logos[i] && (files[l.file] = logos[i]));
  if (page) {
    const out = takeOut(page.data.html);
    files["design.html"] = strToU8(withLogos(out.page, new Map(there.map((l) => [logoKey(l.name), l.file]))));
    for (const f of out.files) files[f.name] = f.data;
  }
  const folder = `${slug(all.design.title, "design")}${version > 1 ? `-v${version}` : ""}`;
  return { name: `${folder}.zip`, data: zipSync({ [folder]: files }) };
}
