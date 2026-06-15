import { createClient } from "@/lib/supabase/client";

const BUCKET = "task-images";
const SIGNED_TTL = 60 * 60; // 1h; editor re-signs on each open.

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

// Upload one image to task-images/{orgId}/{taskId}/{uuid.ext}.
// Returns the storage path plus a fresh signed URL for immediate display.
export async function uploadTaskImage(
  file: File,
  orgId: string,
  taskId: string,
): Promise<{ path: string; signedUrl: string }> {
  const supabase = createClient();
  const ext = (file.name.split(".").pop() || file.type.split("/")[1] || "png")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const path = `${orgId}/${taskId}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);

  const signedUrl = (await signImagePaths([path])).get(path);
  if (!signedUrl) throw new Error("Could not sign uploaded image.");
  return { path, signedUrl };
}

// Resolve short-lived signed URLs for a batch of storage paths.
export async function signImagePaths(
  paths: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (paths.length === 0) return out;
  const supabase = createClient();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrls(paths, SIGNED_TTL);
  if (error || !data) return out;
  for (const row of data) {
    if (row.signedUrl && row.path) out.set(row.path, row.signedUrl);
  }
  return out;
}
