import { BookOpen, X } from "lucide-react";
import type { ArticleRow } from "@/lib/support/api";

/** A help article someone linked to, as the visitor sees it too. */
export function ArticleCard({ article: a, href, onRemove }: { article: ArticleRow; href: string; onRemove?: () => void }) {
  return (
    <div className="relative w-80 max-w-full">
      <a href={href} target="_blank" rel="noopener noreferrer" className="flex gap-3 rounded-xl border bg-card p-3 text-left text-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/40">
        <span className="tone-soft flex size-9 shrink-0 items-center justify-center rounded-lg"><BookOpen className="size-4" /></span>
        <span className={onRemove ? "min-w-0 flex-1 pr-5" : "min-w-0 flex-1"}>
          <span className="line-clamp-2 text-[13.5px] leading-snug font-semibold">{a.title}</span>
          {a.summary && <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{a.summary}</span>}
          <span className="mt-1 block truncate text-xs text-muted-foreground">{href.replace(/^https?:\/\//, "").split("/")[0]}</span>
        </span>
      </a>
      {onRemove && <button type="button" aria-label={`Remove ${a.title}`} title="Remove" onClick={onRemove} className="absolute top-1.5 right-1.5 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"><X className="size-3.5" /></button>}
    </div>
  );
}
