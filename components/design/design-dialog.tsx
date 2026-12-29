"use client";

import { useState } from "react";
import { FileCode2, ImageUp, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { changeDesign, removeDesignFile, uploadDesignFile } from "@/lib/design/api";
import { FIGMA, KIND_IDS, KINDS, MAX_HTML, type Design, type DesignKind } from "@/lib/design/types";

/** Adds a design, or changes what is said about one. Its pages are versions: see VersionDialog. */
export function DesignDialog({ orgId, design, onClose, onSaved }: {
  orgId: string;
  design?: Design;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [title, setTitle] = useState(design?.title ?? "");
  const [kind, setKind] = useState<DesignKind>(design?.kind ?? "page");
  const [notes, setNotes] = useState(design?.notes ?? "");
  const [figma, setFigma] = useState(design?.figma_url ?? "");
  const [html, setHtml] = useState("");
  const [picture, setPicture] = useState<File | null>(null);
  const [keeps, setKeeps] = useState(!!design?.image_path);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const link = figma.trim();
    if (!title.trim()) return setProblem("Give it a name.");
    if (link && !FIGMA.test(link)) return setProblem("The Figma link has to start with https://www.figma.com/.");
    if (!design && !html.trim() && !picture && !link) return setProblem("Add a page, a picture or a Figma link.");
    if (new Blob([html]).size > MAX_HTML) return setProblem("The page is too large (2 MB at most).");
    setProblem("");
    setSaving(true);
    let image = keeps ? design!.image_path : null;
    try {
      if (picture) image = await uploadDesignFile(picture, orgId);
    } catch (e) {
      setSaving(false);
      return setProblem((e as Error).message);
    }
    const res = design
      ? await changeDesign("update_design", {
          p_design: design.id,
          p_changes: { title, kind, notes, figma_url: link || null, image_path: image },
        })
      : await changeDesign("create_design", {
          p_org: orgId,
          p_title: title,
          p_kind: kind,
          p_notes: notes,
          p_html: html.trim() ? html : null,
          p_figma: link || null,
          p_image: image,
        });
    setSaving(false);
    if (res.error !== null) {
      if (picture && image) void removeDesignFile(image);
      return setProblem(res.error);
    }
    if (design?.image_path && design.image_path !== image) void removeDesignFile(design.image_path);
    toast.success(design ? "Design saved" : "Design added");
    onSaved(design?.id ?? (res.data as string));
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{design ? "Edit design" : "New design"}</DialogTitle>
          <DialogDescription>
            {design ? "What it's called and where it comes from." : "Add a page, a picture, a Figma link or all three."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <div className="space-y-1.5">
              <Label htmlFor="design-title">Name</Label>
              <Input id="design-title" autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="design-kind">Type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as DesignKind)}>
                <SelectTrigger id="design-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KIND_IDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {KINDS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {!design && <HtmlField value={html} onChange={setHtml} onProblem={setProblem} />}
          <div className="space-y-1.5">
            <Label htmlFor="design-figma">Figma link</Label>
            <Input
              id="design-figma"
              type="url"
              maxLength={2000}
              placeholder="https://www.figma.com/design/…"
              value={figma}
              onChange={(e) => setFigma(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Picture</Label>
            <div className="flex items-center gap-2">
              <PickFile accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml" onPick={setPicture}>
                <ImageUp /> {picture || keeps ? "Replace" : "Choose a picture"}
              </PickFile>
              {(picture || keeps) && (
                <>
                  <span className="min-w-0 truncate text-sm text-muted-foreground">{picture?.name ?? "Has a picture"}</span>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Remove the picture"
                    onClick={() => {
                      setPicture(null);
                      setKeeps(false);
                    }}
                  >
                    <X />
                  </Button>
                </>
              )}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="design-notes">Notes</Label>
            <Textarea
              id="design-notes"
              maxLength={10000}
              placeholder="What it's for and what was decided. Claude reads this too."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <Problem text={problem} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />} {design ? "Save" : "Add design"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Adds a version to a design. */
export function VersionDialog({ design, onClose, onSaved }: { design: Design; onClose: () => void; onSaved: (number: number) => void }) {
  const [html, setHtml] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!html.trim()) return setProblem("Paste the page or choose a file.");
    if (new Blob([html]).size > MAX_HTML) return setProblem("The page is too large (2 MB at most).");
    setSaving(true);
    const res = await changeDesign("add_design_version", { p_design: design.id, p_html: html, p_note: note });
    setSaving(false);
    if (res.error !== null) return setProblem(res.error);
    toast.success(`Version ${res.data} added`);
    onSaved(res.data);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{design.version ? "New version" : "Add a page"}</DialogTitle>
          <DialogDescription>
            {design.approved_version
              ? `Version ${design.approved_version} stays the approved one until you approve this one.`
              : "Earlier versions are kept."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <HtmlField value={html} onChange={setHtml} onProblem={setProblem} />
          <div className="space-y-1.5">
            <Label htmlFor="version-note">What&apos;s new</Label>
            <Input id="version-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Problem text={problem} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />} Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const Problem = ({ text }: { text: string }) =>
  text && (
    <p role="alert" className="text-sm text-destructive">
      {text}
    </p>
  );

function HtmlField({ value, onChange, onProblem }: { value: string; onChange: (v: string) => void; onProblem: (text: string) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor="design-html">Page (HTML)</Label>
        <PickFile
          accept=".html,.htm,text/html"
          onPick={async (f) => {
            if (f.size > MAX_HTML) return onProblem("The page is too large (2 MB at most).");
            onProblem("");
            onChange(await f.text());
          }}
        >
          <FileCode2 /> Choose a file
        </PickFile>
      </div>
      <Textarea
        id="design-html"
        spellCheck={false}
        placeholder="Paste the HTML, such as from a Claude artifact"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field-sizing-fixed h-32 font-mono text-xs md:text-xs"
      />
    </div>
  );
}

export function PickFile({ accept, onPick, disabled, children }: {
  accept: string;
  onPick: (file: File) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Button asChild size="sm" variant="outline" className="focus-within:ring-3 focus-within:ring-ring/50">
      <label aria-disabled={disabled} className="cursor-pointer aria-disabled:pointer-events-none aria-disabled:opacity-50">
        <input
          type="file"
          accept={accept}
          disabled={disabled}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onPick(file);
          }}
        />
        {children}
      </label>
    </Button>
  );
}
