"use client";

import { useEffect, useRef, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ImageOff, LayoutTemplate } from "lucide-react";
import { FigmaIcon } from "@/components/design/figma-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { designKeys, fetchBrand, fetchFile, fetchHtml } from "@/lib/design/api";
import { forPreview, logoKey, logosIn, withLogos } from "@/lib/design/html";
import type { Design } from "@/lib/design/types";
import { cn } from "@/lib/utils";

export const useBrand = (orgId: string) =>
  useQuery({ queryKey: designKeys.brand(orgId), queryFn: () => fetchBrand(orgId), staleTime: 60_000 });

const file = (path: string) => ({ queryKey: designKeys.file(path), queryFn: () => fetchFile(path), staleTime: Infinity });
export const useFile = (path: string | null) => useQuery({ ...file(path ?? ""), enabled: !!path });

/** One version of a design with its logos in place; undefined while it loads. */
export function useDesignHtml(orgId: string, id: string, number: number | null, enabled = true) {
  const page = useQuery({
    queryKey: designKeys.html(id, number ?? 0),
    queryFn: () => fetchHtml(id, number!),
    enabled: enabled && !!number,
    // A version never changes.
    staleTime: Infinity,
  });
  const brand = useBrand(orgId);
  const used = page.data ? logosIn(page.data) : [];
  const logos = (brand.data?.logos ?? []).filter((l) => used.includes(logoKey(l.name)));
  const files = useQueries({ queries: logos.map((l) => file(l.path)) });
  const waiting = used.length > 0 && (brand.isPending || files.some((f) => f.isPending));
  const html =
    page.data === undefined || waiting
      ? undefined
      : withLogos(page.data, new Map(logos.flatMap((l, i) => (files[i].data ? [[logoKey(l.name), files[i].data] as const] : []))));
  return { html, isError: page.isError };
}

/**
 * Shows the page of a design. People and AI tools write these, scripts
 * included, so it runs apart from the app: never add allow-same-origin, which
 * would let a design act as whoever looks at it.
 */
export function DesignFrame({ html, title, className, style, still = false }: {
  html: string;
  title: string;
  className?: string;
  style?: React.CSSProperties;
  /** A picture of it: can't be clicked or reached with the keyboard. */
  still?: boolean;
}) {
  return (
    <iframe
      title={title}
      srcDoc={forPreview(html)}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      tabIndex={still ? -1 : undefined}
      aria-hidden={still || undefined}
      className={cn("border-0 bg-white", still && "pointer-events-none", className)}
      style={style}
    />
  );
}

const WIDE = 1280;

/** A small picture of a design, loaded once it comes into view. */
export function DesignThumb({ design }: { design: Design }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = box.current!;
    const size = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    const view = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        view.disconnect();
      },
      { rootMargin: "200px" },
    );
    size.observe(el);
    view.observe(el);
    return () => {
      size.disconnect();
      view.disconnect();
    };
  }, []);
  const number = design.approved_version ?? design.version;
  // A picture someone chose says more than a scaled page, and loads faster.
  const picture = useFile(seen ? design.image_path : null);
  const page = useDesignHtml(design.org_id, design.id, number, seen && !design.image_path);
  const scale = width / WIDE;

  return (
    <div ref={box} className="relative aspect-[16/10] overflow-hidden border-b bg-muted">
      {design.image_path ? (
        picture.data ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture.data} alt="" className="size-full object-cover object-top" />
        ) : (
          <Blank failed={picture.isError} />
        )
      ) : number ? (
        page.html !== undefined && scale > 0 ? (
          <DesignFrame
            still
            html={page.html}
            title={design.title}
            className="absolute top-0 left-0 origin-top-left"
            style={{ width: WIDE, height: WIDE * 0.625, transform: `scale(${scale})` }}
          />
        ) : (
          <Blank failed={page.isError} />
        )
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground">
          {design.figma_url ? <FigmaIcon className="size-8" /> : <LayoutTemplate className="size-8" />}
        </div>
      )}
    </div>
  );
}

export const Blank = ({ failed }: { failed: boolean }) =>
  failed ? (
    <div className="flex size-full items-center justify-center gap-2 text-sm text-muted-foreground">
      <ImageOff className="size-4" /> Couldn&apos;t load it
    </div>
  ) : (
    <Skeleton className="size-full rounded-none" />
  );
