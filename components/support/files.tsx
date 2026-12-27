"use client";

import { useQuery } from "@tanstack/react-query";
import { File as FileIcon } from "lucide-react";
import { isPicture } from "@/lib/chat/api";
import { fileSize } from "@/lib/chat/show";
import { supportFileUrl } from "@/lib/support/api";
import type { SupportFile } from "@/lib/support/types";

export function SupportFiles({ files }: { files: SupportFile[] }) {
  return (
    <ul className="flex flex-wrap gap-2 py-1">
      {files.map((f) => <li key={f.path} className="max-w-full min-w-0">{isPicture(f.mime) ? <Picture file={f} /> : <Other file={f} />}</li>)}
    </ul>
  );
}

function Picture({ file: f }: { file: SupportFile }) {
  const { data: url, isPending } = useQuery({
    queryKey: ["support-file", f.path],
    queryFn: () => supportFileUrl(f.path),
    // The link works for an hour.
    staleTime: 50 * 60_000,
  });
  if (!url && !isPending) return <Other file={f} />;
  const w = f.width ?? 320;
  const h = f.height ?? 240;
  const scale = Math.min(1, 280 / w, 260 / h);
  return (
    <a href={url ?? undefined} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border bg-muted" style={{ width: Math.max(40, w * scale), aspectRatio: `${w} / ${h}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt={f.name} className="size-full object-cover" />}
    </a>
  );
}

function Other({ file: f }: { file: SupportFile }) {
  async function open() {
    // Downloaded, never shown here: it comes from a stranger.
    const url = await supportFileUrl(f.path, f.name);
    if (url) window.location.assign(url);
  }
  return (
    <button type="button" onClick={() => void open()} className="flex max-w-72 items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-left hover:bg-muted">
      <FileIcon className="size-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{f.name}</span><span className="block text-xs text-muted-foreground">{fileSize(f.size)}</span></span>
    </button>
  );
}
