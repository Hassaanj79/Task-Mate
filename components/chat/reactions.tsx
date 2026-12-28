"use client";

import { useChat } from "@/components/chat/chat-context";
import type { Reaction } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

/** The reactions to a message, each to join in or take back. */
export function Reactions({ reactions, canWrite = true, onReact }: { reactions: Reaction[]; canWrite?: boolean; onReact: (emoji: string) => void }) {
  const { me, nameOf } = useChat();
  const by = new Map<string, string[]>();
  for (const r of reactions) by.set(r.emoji, [...(by.get(r.emoji) ?? []), r.user_id]);
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {[...by].map(([emoji, who]) => (
        <button
          key={emoji}
          type="button"
          disabled={!canWrite}
          aria-pressed={who.includes(me)}
          title={who.map((id) => (id === me ? "You" : nameOf(id))).join(", ")}
          onClick={() => onReact(emoji)}
          className={cn(
            "flex h-7 items-center gap-1 rounded-full border bg-card px-2 text-xs font-semibold tabular-nums transition enabled:hover:border-border-strong enabled:active:scale-95",
            who.includes(me) && "border-primary/50 bg-accent text-accent-foreground",
          )}
        >
          <span className="text-base leading-none">{emoji}</span> {who.length}
        </button>
      ))}
    </div>
  );
}
