"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, Flag, Hand, Hash, Leaf, Lightbulb, Pizza, Plane, SmilePlus, Smile, Trophy } from "lucide-react";
import { ICON_BUTTON } from "@/components/chat/parts";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Emoji } from "@/lib/chat/emoji";
import { setSkinTone, usedEmoji, useRecentEmoji, useSkinTone } from "@/lib/chat/recent-emoji";
import { cn } from "@/lib/utils";

/** All emoji, fetched the first time they are needed. */
export const useEmoji = (wanted: boolean) =>
  useQuery({
    queryKey: ["emoji"],
    queryFn: () => import("@/lib/chat/emoji"),
    enabled: wanted,
    staleTime: Infinity,
    gcTime: Infinity,
    structuralSharing: false,
  }).data;

const ICONS = [Smile, Hand, Leaf, Pizza, Plane, Trophy, Lightbulb, Hash, Flag];

export function EmojiPicker({
  onPick,
  children,
  label = "Add a reaction", align = "end" }: {
  onPick: (emoji: string) => void;
  children?: React.ReactNode;
  label?: string; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {children ?? (
          <button type="button" aria-label={label} title={label} className={ICON_BUTTON}>
            <SmilePlus className="size-4" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align={align} className="w-80 gap-2 p-2">
        <Choices
          onPick={(char) => {
            usedEmoji(char);
            onPick(char);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function Choices({ onPick }: { onPick: (char: string) => void }) {
  const all = useEmoji(true);
  const recent = useRecentEmoji();
  const tone = useSkinTone();
  const list = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [over, setOver] = useState("");
  const wanted = q.trim();
  const found = all && wanted ? all.findEmoji(wanted) : [];

  const button = (char: string, name: string) => (
    <button
      key={char}
      type="button"
      aria-label={name.replace(/_/g, " ")}
      onClick={() => onPick(char)}
      onPointerEnter={() => setOver(name)}
      onFocus={() => setOver(name)}
      className="flex aspect-square items-center justify-center rounded-md text-[21px] leading-none outline-none transition-transform hover:scale-115 hover:bg-accent focus-visible:bg-accent motion-reduce:transition-none"
    >
      {char}
    </button>
  );
  const grid = (emoji: Emoji[]) => (
    <div className="grid grid-cols-8">{emoji.map((e) => button(all!.toned(e, tone), e.name))}</div>
  );
  const jump = (i: number) => {
    setQ("");
    // Once the groups are back.
    requestAnimationFrame(() => list.current?.querySelector(`[data-group="${i}"]`)?.scrollIntoView({ block: "start" }));
  };

  return (
    <>
      <Input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && found[0]) {
            e.preventDefault();
            onPick(all!.toned(found[0], tone));
          }
        }}
        placeholder="Search emoji"
        aria-label="Search emoji"
      />
      <div className="flex justify-between">
        <button type="button" aria-label="Recently used" title="Recently used" onClick={() => jump(-1)} className={ICON_BUTTON}>
          <Clock className="size-4" />
        </button>
        {all?.EMOJI_GROUPS.map((g, i) => {
          const Icon = ICONS[i];
          return (
            <button key={g.title} type="button" aria-label={g.title} title={g.title} onClick={() => jump(i)} className={ICON_BUTTON}>
              <Icon className="size-4" />
            </button>
          );
        })}
      </div>
      <div ref={list} className="h-60 overflow-y-auto overscroll-contain">
        {!all ? (
          <p role="status" className="py-16 text-center text-[13px] text-muted-foreground">Loading…</p>
        ) : wanted ? (
          found.length ? grid(found) : <p className="py-16 text-center text-[13px] text-muted-foreground">Nothing found.</p>
        ) : (
          <>
            <section data-group={-1} aria-label="Recently used">
              <h3 className="px-1 py-1 text-xs font-medium text-muted-foreground">Recently used</h3>
              <div className="grid grid-cols-8">{recent.map((c) => button(c, all.emojiOf(c)?.name ?? c))}</div>
            </section>
            {all.EMOJI_GROUPS.map((g, i) => (
              // Those out of sight cost nothing until they're scrolled to.
              <section key={g.title} data-group={i} aria-label={g.title} className="[contain-intrinsic-size:auto_600px] [content-visibility:auto]">
                <h3 className="px-1 pt-2 pb-1 text-xs font-medium text-muted-foreground">{g.title}</h3>
                {grid(g.emoji)}
              </section>
            ))}
          </>
        )}
      </div>
      <div className="flex h-7 items-center justify-between gap-2 border-t pt-2">
        <span aria-hidden className="truncate text-xs text-muted-foreground">{over && `:${over}:`}</span>
        <span role="group" aria-label="Skin tone" className="flex shrink-0">
          {(all?.TONES ?? []).map((t, i) => (
            <button
              key={t || "none"}
              type="button"
              aria-label={i ? `Skin tone ${i}` : "No skin tone"}
              aria-pressed={t === tone}
              onClick={() => setSkinTone(t)}
              className={cn("rounded-md px-0.5 text-[15px] leading-6", t === tone && "bg-accent")}
            >
              {`✋${t}`}
            </button>
          ))}
        </span>
      </div>
    </>
  );
}
