import { MAX_IMAGE_BYTES } from "@/lib/editor-images";
import { createClient } from "@/lib/supabase/client";

const BUCKET = "doc-images";
const TTL = 60 * 60 * 12;

/** Puts a picture in storage and returns its path, or throws in words. */
export async function uploadDocImage(file: File, orgId: string, docId: string) {
  if (file.size > MAX_IMAGE_BYTES) throw new Error("That image is too large (10 MB at most).");
  if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type))
    throw new Error("Use a PNG, JPEG, GIF, WebP or AVIF image.");
  const path = `${orgId}/${docId}/${crypto.randomUUID()}.${file.type.split("/")[1]}`;
  const { error } = await createClient().storage.from(BUCKET).upload(path, file, { contentType: file.type });
  if (error) throw new Error("The image couldn't be uploaded. Try again.");
  return path;
}

// Addresses for pictures expire, so the document keeps their paths. Those asked
// for together are signed together.
const cache = new Map<string, { until: number; url: Promise<string | null> }>();
let batch: Map<string, (url: string | null) => void> | null = null;

export function docImageUrl(path: string): Promise<string | null> {
  const known = cache.get(path);
  if (known && known.until > Date.now()) return known.url;
  const url = new Promise<string | null>((resolve) => {
    if (!batch) {
      const mine = (batch = new Map());
      setTimeout(async () => {
        batch = null;
        const { data } = await createClient()
          .storage.from(BUCKET)
          .createSignedUrls([...mine.keys()], TTL);
        for (const [p, done] of mine) {
          const signed = data?.find((d) => d.path === p)?.signedUrl ?? null;
          if (!signed) cache.delete(p);
          done(signed);
        }
      }, 20);
    }
    batch.set(path, resolve);
  });
  cache.set(path, { until: Date.now() + (TTL - 600) * 1000, url });
  return url;
}
