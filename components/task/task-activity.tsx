"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type JSONContent } from "@tiptap/react";
import { Loader2, SendHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ActivityLine } from "@/components/task/activity-feed";
import { RichTextEditor } from "@/components/task/rich-text-editor";
import { fetchActivity, fetchComments, qk } from "@/lib/queries";
import { addComment, deleteComment } from "@/lib/actions/comments";
import { createClient } from "@/lib/supabase/client";
import { initials, displayName, relativeTime } from "@/lib/format";
import { useProject } from "@/components/project/project-context";
import { extractMentionIds } from "@/lib/mention";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const EMPTY: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

const isEmpty = (doc: JSONContent) => !/"text"|"mention"/.test(JSON.stringify(doc.content ?? []));

/** Everything that happened to a task, oldest first, with the comment box below. */
export function TaskActivity({
  orgId,
  taskId,
  currentUserId,
  canComment,
}: {
  orgId: string;
  taskId: string;
  currentUserId: string;
  canComment: boolean;
}) {
  const queryClient = useQueryClient();
  const { members } = useProject();
  const mentionMembers = members.map((m) => ({ id: m.id, label: displayName(m) }));
  const [draft, setDraft] = useState<JSONContent>(EMPTY);
  const [key, setKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [commentsOnly, setCommentsOnly] = useState(false);

  const { data: comments = [], isLoading } = useQuery({
    queryKey: qk.comments(taskId),
    queryFn: () => fetchComments(taskId),
  });
  const { data: events = [] } = useQuery({
    queryKey: qk.activity(taskId),
    queryFn: () => fetchActivity(taskId),
  });

  // Realtime for this task's comments.
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`comments-${taskId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "comments", filter: `task_id=eq.${taskId}` },
        () => queryClient.invalidateQueries({ queryKey: qk.comments(taskId) }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [taskId, queryClient]);

  // Stay at the newest entry, unless the person scrolled up to read.
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useEffect(() => {
    if (!content.current) return;
    const observer = new ResizeObserver(() => {
      const box = scroller.current;
      if (box && atEnd.current) box.scrollTop = box.scrollHeight;
    });
    observer.observe(content.current);
    return () => observer.disconnect();
  }, []);

  async function submit() {
    if (submitting || isEmpty(draft)) return;
    setSubmitting(true);
    const res = await addComment(orgId, taskId, draft, extractMentionIds(draft));
    setSubmitting(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    atEnd.current = true;
    setDraft(EMPTY);
    setKey((k) => k + 1);
    queryClient.invalidateQueries({ queryKey: qk.comments(taskId) });
  }

  async function remove(id: string) {
    const res = await deleteComment(id);
    if (res.error) toast.error(res.error);
    else queryClient.invalidateQueries({ queryKey: qk.comments(taskId) });
  }

  const entries = [
    ...comments.map((comment) => ({ at: Date.parse(comment.created_at), comment, event: null })),
    // A comment is already here as itself.
    ...(commentsOnly ? [] : events.filter((e) => e.action !== "commented")).map((event) => ({
      at: Date.parse(event.created_at),
      comment: null,
      event,
    })),
  ].sort((a, b) => a.at - b.at);

  return (
    <>
      <div className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <h3 className="text-sm font-semibold">Activity</h3>
        <div className="flex rounded-lg bg-secondary p-0.5 text-xs font-medium">
          {[false, true].map((only) => (
            <button
              key={String(only)}
              type="button"
              aria-pressed={commentsOnly === only}
              onClick={() => setCommentsOnly(only)}
              className={cn(
                "rounded-md px-2 py-1 transition",
                commentsOnly === only
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {only ? `Comments${comments.length ? ` ${comments.length}` : ""}` : "All"}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={scroller}
        onScroll={(e) => {
          const box = e.currentTarget;
          atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
        className="min-h-0 flex-1 lg:overflow-y-auto"
      >
        <div ref={content} className="space-y-3 p-4">
          {entries.map(({ comment: c, event }) =>
            event ? (
              <ActivityLine key={event.id} event={event} />
            ) : (
              c && (
                <article key={c.id} className="group/comment rounded-xl border bg-card p-3 shadow-xs">
                  <header className="mb-1.5 flex items-center gap-2">
                    <Avatar className="size-6">
                      <AvatarImage src={c.author?.avatar_url ?? undefined} />
                      <AvatarFallback person={c.author?.id} className="text-[9px]">
                        {initials(c.author?.full_name, c.author?.email)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="truncate text-sm font-medium">{displayName(c.author)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {relativeTime(c.created_at)}
                    </span>
                    {c.author_id === currentUserId && (
                      <button
                        type="button"
                        onClick={() => remove(c.id)}
                        aria-label="Delete comment"
                        title="Delete comment"
                        className="ml-auto rounded p-1 text-muted-foreground transition hover:text-destructive focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/comment:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </header>
                  <RichTextEditor
                    value={c.body as JSONContent}
                    editable={false}
                    mentionMembers={mentionMembers}
                  />
                </article>
              )
            ),
          )}
          {entries.length === 0 && !isLoading && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {commentsOnly ? "No comments yet." : "Nothing here yet."}
            </p>
          )}
        </div>
      </div>

      {canComment && (
        <div
          className="sticky bottom-0 shrink-0 border-t bg-background p-3"
          onKeyDownCapture={(e) => {
            if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
            e.preventDefault();
            e.stopPropagation();
            void submit();
          }}
        >
          <RichTextEditor
            key={key}
            variant="composer"
            value={EMPTY}
            placeholder="Write a comment… @ to tag someone"
            onChange={setDraft}
            mentionMembers={mentionMembers}
            className="min-h-10"
            actions={
              <Button
                size="sm"
                onClick={submit}
                disabled={submitting || isEmpty(draft)}
                title="Send (⌘ or Ctrl + Enter)"
              >
                {submitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <SendHorizontal className="size-4" />
                )}
                Comment
              </Button>
            }
          />
        </div>
      )}
    </>
  );
}
