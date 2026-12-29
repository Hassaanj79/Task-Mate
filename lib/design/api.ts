import { createClient } from "@/lib/supabase/client";
import type { Brand, Design, DesignFunctions, DesignVersion } from "@/lib/design/types";

// The brand and the designs are read and changed straight from the browser: the
// database's rules and functions (migration 0073) decide who may.

const BUCKET = "design-files";
const MAX_FILE = 10 * 1024 * 1024;

export const designKeys = {
  brand: (orgId: string) => ["brand", orgId] as const,
  list: (orgId: string) => ["designs", orgId] as const,
  one: (id: string) => ["design", id] as const,
  versions: (id: string) => ["design", id, "versions"] as const,
  html: (id: string, number: number) => ["design", id, "html", number] as const,
  file: (path: string) => ["design-file", path] as const,
};

const notSetUp = (code: string | undefined) => code === "PGRST205" || code === "42P01";

/** What went wrong, in words. P0001 and 42501 come from our functions, written for people. */
function words(error: { code?: string; message: string } | null): string | null {
  if (!error) return null;
  if (error.code === "P0001" || (error.code === "42501" && !/row-level|permission denied/.test(error.message)))
    return error.message;
  if (error.code?.startsWith("23")) return "Something in it is too long or isn't filled in right.";
  return "That didn't work. Check your connection and try again.";
}

/** The brand, empty until someone fills it in; null before migration 0073. */
export async function fetchBrand(orgId: string): Promise<Brand | null> {
  const { data, error } = await createClient().from("brands").select("*").eq("org_id", orgId).maybeSingle();
  if (notSetUp(error?.code)) return null;
  if (error) throw error;
  return (
    data ?? { org_id: orgId, about: "", voice: "", layout: "", rules: "", colors: [], fonts: [], logos: [], updated_by: null, updated_at: "" }
  );
}

/** Every design, last changed first; null before migration 0073. */
export async function fetchDesigns(orgId: string): Promise<Design[] | null> {
  const { data, error } = await createClient()
    .from("designs")
    .select("*")
    .eq("org_id", orgId)
    .order("updated_at", { ascending: false })
    .limit(1000);
  if (notSetUp(error?.code)) return null;
  if (error) throw error;
  return data;
}

export async function fetchDesign(id: string): Promise<Design | null> {
  const { data, error } = await createClient().from("designs").select("*").eq("id", id).maybeSingle();
  if (error?.code === "22P02" || notSetUp(error?.code)) return null;
  if (error) throw error;
  return data;
}

export async function fetchVersions(id: string): Promise<Omit<DesignVersion, "html">[]> {
  const { data, error } = await createClient()
    .from("design_versions")
    .select("design_id, number, note, via, created_by, created_at")
    .eq("design_id", id)
    .order("number", { ascending: false });
  if (error) throw error;
  return data;
}

export async function fetchHtml(id: string, number: number): Promise<string> {
  const { data, error } = await createClient()
    .from("design_versions")
    .select("html")
    .eq("design_id", id)
    .eq("number", number)
    .single();
  if (error) throw error;
  return data.html;
}

/** Changes the brand or a design. */
export async function changeDesign<K extends keyof DesignFunctions>(
  change: K,
  args: DesignFunctions[K]["Args"],
): Promise<{ data: DesignFunctions[K]["Returns"]; error: null } | { data: null; error: string }> {
  const { data, error } = await createClient().rpc(change, args as never);
  return error ? { data: null, error: words(error)! } : { data: data as DesignFunctions[K]["Returns"], error: null };
}

/** Puts a picture in storage and returns its path, or throws in words. */
export async function uploadDesignFile(file: File, orgId: string): Promise<string> {
  if (file.size > MAX_FILE) throw new Error("That picture is too large (10 MB at most).");
  const ext = /^image\/(png|jpeg|gif|webp|avif|svg\+xml)$/.exec(file.type)?.[1];
  if (!ext) throw new Error("Use a PNG, JPEG, GIF, WebP, AVIF or SVG picture.");
  const path = `${orgId}/${crypto.randomUUID()}.${ext === "svg+xml" ? "svg" : ext}`;
  const { error } = await createClient().storage.from(BUCKET).upload(path, file, { contentType: file.type });
  if (error) throw new Error("The picture couldn't be uploaded. Try again.");
  return path;
}

export const removeDesignFile = (path: string) => createClient().storage.from(BUCKET).remove([path]);

/** A file as a data: address, which also works inside a design and in a copy of it. */
export async function fetchFile(path: string): Promise<string> {
  const { data, error } = await createClient().storage.from(BUCKET).download(path);
  if (error) throw error;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(data);
  });
}
