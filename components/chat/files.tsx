"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, File as FileIcon, FileArchive, FileSpreadsheet, FileText, X } from "lucide-react";
import { toast } from "sonner";
import { ICON_BUTTON } from "@/components/chat/parts";
import { useFileUrl, VoiceMessage } from "@/components/chat/voice";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { chatFileUrl, isPicture } from "@/lib/chat/api";
import { fileSize } from "@/lib/chat/show";
import type { ChatFile } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const isVideo = (f: ChatFile) => /^video\/(mp4|webm|quicktime)$/.test(f.mime);

/** What came with a message: sound to play, pictures and films to look at, files to save. */
export function Files({ files }: { files: ChatFile[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const pictures = files.filter((f) => isPicture(f.mime));
  return (
    <div className="flex flex-wrap gap-1.5">
      {pictures.map((f, i) => (
        <Picture key={f.path} file={f} alone={pictures.length === 1} onOpen={() => setOpen(i)} />
      ))}
      {files
        .filter((f) => !isPicture(f.mime))
        .map((f) =>
          f.seconds ? <VoiceMessage key={f.path} file={f} /> : isVideo(f) ? <Film key={f.path} file={f} /> : <FileCard key={f.path} file={f} />,
        )}
      {open !== null && <Viewer pictures={pictures} at={open} onMove={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Picture({ file, alone, onOpen }: { file: ChatFile; alone: boolean; onOpen: () => void }) {
  const { data: url, isPending } = useFileUrl(file.path);
  if (!isPending && !url) return <FileCard file={file} />;
  const { width, height } = file;
  // Its place is kept while it loads, so that nothing jumps.
  const known = alone && width && height;
  const scale = known ? Math.min(1, 380 / width, 300 / height) : 1;
  return (
    <button
      type="button"
      aria-label={`Open ${file.name}`}
      onClick={onOpen}
      style={known ? { width: Math.max(width * scale, 60), aspectRatio: `${width} / ${height}` } : undefined}
      className={cn("block max-w-full cursor-zoom-in overflow-hidden rounded-lg bg-muted", !known && (alone ? "h-52 min-w-24" : "size-36"))}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt={file.name} className={cn("size-full transition-transform duration-300 hover:scale-[1.02] motion-reduce:transition-none", known || !alone ? "object-cover" : "object-contain")} />}
    </button>
  );
}

function Film({ file }: { file: ChatFile }) {
  const { data: url } = useFileUrl(file.path);
  return <video src={url ?? undefined} controls preload="metadata" aria-label={file.name} className="aspect-video w-96 max-w-full rounded-lg bg-black" />;
}

/** One picture at a time, large; the arrows go through those of the message. */
function Viewer({ pictures, at, onMove, onClose }: { pictures: ChatFile[]; at: number; onMove: (i: number) => void; onClose: () => void }) {
  const file = pictures[at];
  const { data: url } = useFileUrl(file.path);
  const many = pictures.length > 1;
  useEffect(() => {
    if (!many) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") onMove((at - 1 + pictures.length) % pictures.length);
      if (e.key === "ArrowRight") onMove((at + 1) % pictures.length);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [many, at, pictures.length, onMove]);
  const arrow = "absolute top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="dark flex h-[92dvh] w-[96vw] max-w-none flex-col gap-0 overflow-hidden border-0 bg-[#141414] p-0 text-foreground sm:max-w-6xl">
        <div className="flex h-12 shrink-0 items-center gap-2 px-4">
          <DialogTitle className="truncate text-sm font-medium">{file.name}</DialogTitle>
          <span className="shrink-0 text-xs text-muted-foreground">
            {fileSize(file.size)}
            {many && `, ${at + 1} of ${pictures.length}`}
          </span>
          <button type="button" aria-label="Download" title="Download" onClick={() => download(file)} className={cn(ICON_BUTTON, "ml-auto")}>
            <Download className="size-4" />
          </button>
          <button type="button" aria-label="Close" title="Close" onClick={onClose} className={ICON_BUTTON}>
            <X className="size-4" />
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url && <img src={url} alt={file.name} className="size-full object-contain" />}
          {many && (
            <>
              <button type="button" aria-label="Previous picture" onClick={() => onMove((at - 1 + pictures.length) % pictures.length)} className={cn(arrow, "left-3")}>
                <ChevronLeft className="size-5" />
              </button>
              <button type="button" aria-label="Next picture" onClick={() => onMove((at + 1) % pictures.length)} className={cn(arrow, "right-3")}>
                <ChevronRight className="size-5" />
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

async function download(file: ChatFile) {
  const url = await chatFileUrl(file.path, file.name).catch(() => null);
  if (url) window.location.assign(url);
  else toast.error("That file isn't there anymore.");
}

const KIND = [
  [/pdf/, FileText, "red"],
  [/sheet|excel|csv/, FileSpreadsheet, "green"],
  [/word|document|text/, FileText, "blue"],
  [/zip|compressed|tar/, FileArchive, "amber"],
] as const;

function FileCard({ file }: { file: ChatFile }) {
  const [, Icon, tone] = KIND.find(([kind]) => kind.test(file.mime)) ?? [null, FileIcon, "slate"];
  return (
    <button
      type="button"
      onClick={() => download(file)}
      className="flex max-w-72 items-center gap-2.5 rounded-lg border bg-card p-2 pr-3 text-left transition hover:border-border-strong"
    >
      <span data-tone={tone} className="tone-soft flex size-9 shrink-0 items-center justify-center rounded-md">
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium">{file.name}</span>
        <span className="block text-xs text-muted-foreground">{fileSize(file.size)}</span>
      </span>
      <Download className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
