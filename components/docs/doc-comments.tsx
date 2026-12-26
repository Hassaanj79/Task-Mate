"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/react";
import { Check, Loader2, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Person } from "@/components/docs/share-doc";
import { RichTextEditor } from "@/components/task/rich-text-editor";
import { changeDoc, docKeys, fetchDocComments } from "@/lib/docs/api";
import type { DocAccess, DocComment } from "@/lib/docs/types";
import { displayName, relativeTime } from "@/lib/format";
import { extractMentionIds, type MentionMember } from "@/lib/mention";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/database.types";
import { cn } from "@/lib/utils";

const EMPTY: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };
const isEmpty = (doc: JSONContent) => !/"text"|"mention"/.test(JSON.stringify(doc.content ?? []));
const textOf = (n: JSONContent): string =>
  n.type === "text"
    ? (n.text ?? "")
    : n.type === "mention"
      ? `@${n.attrs?.label ?? ""}`
      : (n.content ?? []).map(textOf).join(n.type === "paragraph" ? "" : " ");

export function DocComments({
  docId,
  access,
  meId,
  people,
  mentions,
  quote,
  onQuoteDone,
  onShowQuote,
}: {
  docId: string;
  access: DocAccess;
  meId: string;
  people: Profile[];
  mentions: MentionMember[];
  /** The words picked in the text to comment on. */
  quote: string | null;
  onQuoteDone: () => void;
  onShowQuote: (quote: string) => void;
}) {
  const queryClient = useQueryClient();
  const [showResolved, setShowResolved] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const { data: comments = [], isLoading } = useQuery({
    queryKey: docKeys.comments(docId),
    queryFn: () => fetchDocComments(docId),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: docKeys.comments(docId) });

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`doc-comments-${docId}-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "doc_comments", filter: `doc_id=eq.${docId}` },
        () => queryClient.invalidateQueries({ queryKey: docKeys.comments(docId) }),
      )
      .subscribe();
    return () => void supabase.removeChannel(channel);
  }, [docId, queryClient]);

  const threads = comments.filter((c) => !c.parent_id && (showResolved || !c.resolved_at)).reverse();
  const resolved = comments.filter((c) => !c.parent_id && c.resolved_at).length;
  const person = (id: string | null) => people.find((p) => p.id === id);

  async function send(body: JSONContent, parent: string | null) {
    const error = await changeDoc("comment_on_doc", {
      p_doc: docId,
      p_body: body,
      p_quote: parent ? null : quote,
      p_parent: parent,
      p_mentions: extractMentionIds(body),
      p_text: textOf(body).trim(),
    });
    if (error) {
      toast.error(error);
      return false;
    }
    if (parent) setReplyTo(null);
    else onQuoteDone();
    await refresh();
    return true;
  }
  async function act(change: Promise<string | null>) {
    const error = await change;
    if (error) toast.error(error);
    void refresh();
  }

  const one = (c: DocComment, thread: boolean) => (
    <div key={c.id} className="group/comment">
      <div className="mb-1 flex items-center gap-2">
        <Person person={person(c.author_id)} size="size-6" />
        <span className="truncate text-sm font-medium">{displayName(person(c.author_id))}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(c.created_at)}</span>
        <span className="ml-auto flex">
          {(c.author_id === meId ? access >= 2 : access >= 4) && (
            <Button
              size="icon-xs"
              variant="ghost"
              title="Delete comment"
              aria-label="Delete comment"
              className="text-muted-foreground hover:text-destructive focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/comment:opacity-100"
              onClick={() => act(changeDoc("delete_doc_comment", { p_comment: c.id }))}
            >
              <Trash2 />
            </Button>
          )}
          {thread && access >= 2 && (
            <Button
              size="icon-xs"
              variant="ghost"
              title={c.resolved_at ? "Open again" : "Mark as done"}
              aria-label={c.resolved_at ? "Open again" : "Mark as done"}
              onClick={() => act(changeDoc("resolve_doc_comment", { p_comment: c.id, p_resolved: !c.resolved_at }))}
            >
              {c.resolved_at ? <RotateCcw /> : <Check />}
            </Button>
          )}
        </span>
      </div>
      <RichTextEditor value={c.body} editable={false} mentionMembers={mentions} />
    </div>
  );

  return (
    <div className="space-y-3 p-4">
      {access >= 2 && (
        <div className="space-y-2">
          {quote && (
            <div className="flex items-start gap-2 rounded-lg border-l-3 border-brand bg-muted px-3 py-2 text-xs">
              <span className="line-clamp-3 flex-1">{quote}</span>
              <button type="button" aria-label="Don't quote" title="Don't quote" onClick={onQuoteDone}>
                <X className="size-3.5" />
              </button>
            </div>
          )}
          <Composer
            placeholder={quote ? "Comment on this… @ to tag someone" : "Write a comment… @ to tag someone"}
            mentions={mentions}
            onSend={(body) => send(body, null)}
          />
        </div>
      )}
      {resolved > 0 && (
        <button
          type="button"
          onClick={() => setShowResolved(!showResolved)}
          className="text-xs font-medium text-primary"
        >
          {showResolved ? "Hide" : "Show"} {resolved} done
        </button>
      )}
      {threads.map((c) => (
        <article
          key={c.id}
          aria-label="Comment"
          className={cn("space-y-3 rounded-xl border bg-card p-3 shadow-xs", c.resolved_at && "opacity-70")}
        >
          {c.quote && (
            <button
              type="button"
              title="Show it in the text"
              onClick={() => onShowQuote(c.quote!)}
              className="line-clamp-2 w-full rounded border-l-3 border-brand bg-muted px-2.5 py-1.5 text-left text-xs hover:bg-secondary"
            >
              {c.quote}
            </button>
          )}
          {one(c, true)}
          {comments
            .filter((r) => r.parent_id === c.id)
            .map((r) => (
              <div key={r.id} className="border-l pl-3">
                {one(r, false)}
              </div>
            ))}
          {access >= 2 &&
            (replyTo === c.id ? (
              <Composer placeholder="Reply…" mentions={mentions} onSend={(body) => send(body, c.id)} />
            ) : (
              <button
                type="button"
                onClick={() => setReplyTo(c.id)}
                className="text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Reply
              </button>
            ))}
        </article>
      ))}
      {threads.length === 0 && !isLoading && (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No comments{resolved ? " left to deal with" : " yet"}.
          {access >= 2 && !resolved && <br />}
          {access >= 2 && !resolved && "Select some text to comment on it."}
        </p>
      )}
    </div>
  );
}

function Composer({
  placeholder,
  mentions,
  onSend,
}: {
  placeholder: string;
  mentions: MentionMember[];
  onSend: (body: JSONContent) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(EMPTY);
  const [key, setKey] = useState(0);
  const [sending, setSending] = useState(false);

  async function send() {
    if (sending || isEmpty(draft)) return;
    setSending(true);
    const sent = await onSend(draft);
    setSending(false);
    if (!sent) return;
    setDraft(EMPTY);
    setKey((k) => k + 1);
  }
  return (
    <div
      onKeyDownCapture={(e) => {
        if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
        e.preventDefault();
        e.stopPropagation();
        void send();
      }}
    >
      <RichTextEditor
        key={key}
        variant="composer"
        value={EMPTY}
        placeholder={placeholder}
        onChange={setDraft}
        mentionMembers={mentions}
        className="min-h-10"
        actions={
          <Button size="sm" onClick={send} disabled={sending || isEmpty(draft)} title="Send (⌘ or Ctrl + Enter)">
            {sending && <Loader2 className="animate-spin" />}
            Send
          </Button>
        }
      />
    </div>
  );
}
