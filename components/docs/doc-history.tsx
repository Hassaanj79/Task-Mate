"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { DocText } from "@/components/docs/doc-text";
import { docKeys, fetchDocActivity, fetchDocVersion, fetchDocVersions } from "@/lib/docs/api";
import type { DocEvent, DocVersion } from "@/lib/docs/types";
import { displayName, relativeTime } from "@/lib/format";
import type { MentionMember } from "@/lib/mention";
import type { Profile } from "@/lib/database.types";

const CAN: Record<string, string> = { view: "read", comment: "comment", edit: "edit" };
const WHO: Record<string, string> = {
  private: "only the people added to it",
  project: "people in its project",
  workspace: "everyone in the workspace",
};

function what(e: DocEvent, name: (id: string) => string): string {
  const m = e.meta ?? {};
  switch (e.action) {
    case "created": return "made this page";
    case "renamed": return m.to ? `named it “${m.to}”` : "removed the title";
    case "edited": return "edited the text";
    case "commented": return "commented";
    case "resolved": return "marked a comment as done";
    case "reopened": return "opened a comment again";
    case "access":
      return `opened it to ${WHO[m.audience] ?? "others"}${m.audience === "private" ? "" : `, who can ${CAN[m.role] ?? "read"}`}`;
    case "shared": return `shared it with ${name(m.user)}, who can ${CAN[m.role] ?? "read"}`;
    case "unshared": return `stopped sharing it with ${name(m.user)}`;
    case "public_on": return "turned on the public link";
    case "public_off": return "turned off the public link";
    case "archived": return "moved it to the trash";
    case "restored": return "took it out of the trash";
    default: return e.action.replaceAll("_", " ");
  }
}

export function DocActivity({ docId, people }: { docId: string; people: Profile[] }) {
  const { data, isLoading } = useQuery({
    queryKey: docKeys.activity(docId),
    queryFn: () => fetchDocActivity(docId),
    refetchOnMount: "always",
  });
  const name = (id: string | null) => displayName(people.find((p) => p.id === id));
  if (isLoading) return <Skeleton className="m-4 h-40" />;
  return (
    <ol className="space-y-3 p-4">
      {data?.map((e) => (
        <li key={e.id} className="flex items-baseline gap-2.5 text-xs text-muted-foreground">
          <span className="size-1.5 shrink-0 -translate-y-px rounded-full bg-border-strong" />
          <p className="min-w-0 flex-1">
            <span className="font-medium text-foreground">{name(e.actor_id)}</span> {what(e, name)}
          </p>
          <time className="shrink-0" dateTime={e.created_at} title={format(new Date(e.created_at), "PPp")}>
            {relativeTime(e.created_at)}
          </time>
        </li>
      ))}
    </ol>
  );
}

export function DocVersions({
  docId,
  people,
  mentions,
  onRestore,
}: {
  docId: string;
  people: Profile[];
  mentions: MentionMember[];
  onRestore: (version: DocVersion) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: docKeys.versions(docId),
    queryFn: () => fetchDocVersions(docId),
    refetchOnMount: "always",
  });
  const { data: version } = useQuery({
    queryKey: ["doc-version", open],
    queryFn: () => fetchDocVersion(open!),
    enabled: open !== null,
    staleTime: Infinity,
  });
  if (isLoading) return <Skeleton className="m-4 h-40" />;
  return (
    <div className="space-y-2 p-4">
      <p className="text-xs text-muted-foreground">
        A copy is kept about every ten minutes while someone writes, up to the last 100.
      </p>
      {data.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No earlier versions yet.</p>}
      <ul className="space-y-1">
        {data.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              onClick={() => setOpen(v.id)}
              className="w-full rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-muted"
            >
              <span className="block font-medium">{format(new Date(v.created_at), "MMM d, h:mm a")}</span>
              <span className="text-xs text-muted-foreground">{displayName(people.find((p) => p.id === v.user_id))}</span>
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{version ? format(new Date(version.created_at), "MMMM d, h:mm a") : "Version"}</DialogTitle>
            <DialogDescription>The text as it was then. Restoring keeps today&apos;s text as a version too.</DialogDescription>
          </DialogHeader>
          <div className="min-h-40 flex-1 overflow-y-auto rounded-lg border p-5">
            {version && version.id === open && <DocText key={version.id} content={version.content} people={mentions} />}
          </div>
          <DialogFooter>
            <Button
              disabled={!version}
              onClick={() => {
                onRestore(version!);
                setOpen(null);
              }}
            >
              Restore this version
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
