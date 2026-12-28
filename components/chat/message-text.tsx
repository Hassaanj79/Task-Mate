"use client";

import { Fragment } from "react";
import { useShell } from "@/components/app/shell-context";
import { useChat } from "@/components/chat/chat-context";
import { RecordName } from "@/components/chat/cards";
import { appLink, EVERYONE, onlyEmoji, parse, type Inline } from "@/lib/chat/text";
import { cn } from "@/lib/utils";

export function MessageText({ body, titleOf }: { body: string; /** What to call a link, if not by its address. */ titleOf?: (href: string) => string | undefined }) {
  const { nameOf, me } = useChat();
  const { activeSlug } = useShell();
  const show = (p: Inline, i: number) => {
    switch (p.type) {
      case "text":
        return <Fragment key={i}>{p.text}</Fragment>;
      case "bold":
        return <strong key={i} className="font-semibold">{p.text}</strong>;
      case "italic":
        return <em key={i}>{p.text}</em>;
      case "strike":
        return <s key={i}>{p.text}</s>;
      case "code":
        return <code key={i} className="rounded border bg-muted px-1 py-px font-mono text-[0.9em]">{p.text}</code>;
      case "link": {
        const ours = typeof window === "undefined" ? null : appLink(p.href, window.location.origin, activeSlug);
        return (
          <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-foreground underline decoration-current/30 underline-offset-2 hover:decoration-current">
            {titleOf?.(p.href) ?? (ours ? <RecordName link={ours} /> : p.href.replace(/^https?:\/\//, ""))}
          </a>
        );
      }
      case "mention":
        return (
          <span key={i} className={cn("tm-mention", (p.id === me || p.id === null) && "ring-1 ring-primary/40")}>
            @{p.id ? nameOf(p.id) : EVERYONE}
          </span>
        );
    }
  };
  if (onlyEmoji(body)) return <p className="text-4xl leading-snug">{body}</p>;
  return (
    <div className="space-y-1 text-sm leading-[1.5] break-words [overflow-wrap:anywhere]">
      {parse(body).map((b, i) =>
        b.type === "code" ? (
          <pre key={i} className="overflow-x-auto rounded-lg border bg-muted px-3 py-2 font-mono text-[12.5px] leading-relaxed [overflow-wrap:normal]">
            {b.text}
          </pre>
        ) : (
          <div
            key={i}
            className={cn("whitespace-pre-wrap", b.type === "quote" && "border-l-2 border-border-strong pl-3 text-muted-foreground")}
          >
            {b.lines.map((line, j) => (
              <div key={j} className="min-h-[1.5em]">{line.map(show)}</div>
            ))}
          </div>
        ),
      )}
    </div>
  );
}
