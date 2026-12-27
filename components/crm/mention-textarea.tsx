"use client";

import { Fragment, useId, useRef, useState } from "react";
import { useCrm } from "@/components/crm/crm-context";
import { Badge } from "@/components/crm/parts";
import { Textarea } from "@/components/ui/textarea";
import { splitMentions } from "@/lib/crm/mentions";
import { cn } from "@/lib/utils";

const TYPING = /(?:^|[^\p{L}\p{N}._-])@([^@\n]{0,60})$/u;

/** A text box where "@" lists the team. */
export function MentionTextarea(props: React.ComponentProps<typeof Textarea>) {
  const { people, me } = useCrm();
  const listId = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  const found =
    query === null
      ? []
      : people
          .filter((p) => p.id !== me && p.name.toLowerCase().includes(query.toLowerCase()))
          .slice(0, 6);
  const open = found.length > 0;
  const current = Math.min(active, found.length - 1);

  function look() {
    const el = box.current;
    if (!el || el.selectionStart !== el.selectionEnd) return setQuery(null);
    const next = TYPING.exec(el.value.slice(0, el.selectionStart))?.[1] ?? null;
    if (next !== query) setActive(0);
    setQuery(next);
  }

  function pick(name: string) {
    const el = box.current;
    if (!el || query === null) return;
    const caret = el.selectionStart;
    el.setRangeText(`@${name} `, caret - query.length - 1, caret, "end");
    el.focus();
    setQuery(null);
  }

  return (
    <div className="relative">
      <Textarea
        {...props}
        ref={box}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${current}` : undefined}
        onInput={look}
        onClick={look}
        onBlur={() => setQuery(null)}
        onKeyUp={(e) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) look();
        }}
        onKeyDown={(e) => {
          if (!open || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown") setActive((current + 1) % found.length);
          else if (e.key === "ArrowUp") setActive((current - 1 + found.length) % found.length);
          else if (e.key === "Enter" || e.key === "Tab") pick(found[current].name);
          else if (e.key === "Escape") setQuery(null);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="People to tag"
          className="absolute top-full left-0 z-30 mt-1 w-64 max-w-full rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {found.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === current}
              // Before the text box loses focus.
              onPointerDown={(e) => {
                e.preventDefault();
                pick(p.name);
              }}
              onPointerEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px]",
                i === current && "bg-accent text-accent-foreground",
              )}
            >
              <Badge id={p.id} name={p.name} size="sm" />
              <span className="truncate">{p.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Text with the people tagged in it marked. */
export function MentionText({ children }: { children: string }) {
  const { people } = useCrm();
  return splitMentions(children, people).map((part, i) =>
    part.ids ? (
      <span key={i} className="tm-mention">
        {part.text}
      </span>
    ) : (
      <Fragment key={i}>{part.text}</Fragment>
    ),
  );
}
