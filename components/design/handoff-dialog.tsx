"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { useShell } from "@/components/app/shell-context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { handoffLink } from "@/lib/actions/design";
import type { Design } from "@/lib/design/types";

/** Gives a version of a design to a coding agent: a message to paste, with a link to all it needs. */
export function HandoffDialog({ design, version, approved, onClose }: {
  design: Design;
  /** 0 when it has no page of its own. */
  version: number;
  approved: boolean;
  onClose: () => void;
}) {
  const { activeSlug } = useShell();
  const [extra, setExtra] = useState("");
  const [copied, setCopied] = useState(false);
  const { data, isError } = useQuery({
    queryKey: ["design-handoff", design.id, version],
    queryFn: () => handoffLink(design.id, version),
    // Every time it opens, a link that lasts the whole day.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const problem = data?.error ?? (isError ? "The link couldn't be made. Close this and try again." : "");
  const url = data?.error === null ? location.origin + data.path : null;
  const message = `Build the design "${design.title}"${version ? ` (version ${version})` : ""} in this project.

1. Download its package and unzip it outside the project's source code:
   curl -fL "${url ?? "…"}" -o design.zip
2. Read HANDOFF.md in it first and follow it. It says how to build the design and when it's done.
${extra.trim() ? `\nAlso: ${extra.trim()}\n` : ""}
The link works for 24 hours. If it has ended and Task Mate is connected, call get_handoff with design_id "${design.id}"${version ? `, version ${version}` : ""} and, if it asks for one, workspace "${activeSlug}".`;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Hand off{version > 1 ? ` version ${version}` : ""}</DialogTitle>
          <DialogDescription>
            Paste this into Claude Code, Cursor, Codex or any other agent that can run commands, in the project you want it built in.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!approved && (
            <p data-tone="amber" className="tone-soft rounded-lg px-3 py-2 text-sm">
              {`This ${version ? "version" : "design"} isn't approved yet. The agent is told so.`}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="handoff-extra">Anything to add?</Label>
            <Textarea
              id="handoff-extra"
              autoFocus
              maxLength={2000}
              placeholder="Put it at /pricing and use the plans we already have in Stripe"
              value={extra}
              onChange={(e) => {
                setExtra(e.target.value);
                setCopied(false);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="handoff-message">Message for the agent</Label>
            <Textarea
              id="handoff-message"
              readOnly
              value={message}
              onFocus={(e) => e.target.select()}
              className="field-sizing-fixed h-52 font-mono text-xs md:text-xs"
            />
          </div>
          {problem ? (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Whoever has the link can download this design and your brand for 24 hours, without signing in.
            </p>
          )}
        </div>
        <DialogFooter>
          {url && (
            <Button variant="outline" asChild>
              <a href={url} download>
                <Download /> Download files
              </a>
            </Button>
          )}
          <Button
            disabled={!url}
            onClick={() =>
              navigator.clipboard.writeText(message).then(
                () => setCopied(true),
                () => toast.error("The browser didn't allow copying. Select the text and copy it."),
              )
            }
          >
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy message"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
