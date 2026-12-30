"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ImageUp, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { Lines } from "@/components/app/screen-skeleton";
import { listClass, Section } from "@/components/app/section";
import { useLevel, useShell } from "@/components/app/shell-context";
import { PickFile } from "@/components/design/design-dialog";
import { NotSwitchedOn } from "@/components/design/designs-view";
import { Blank, useBrand, useFile } from "@/components/design/preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { changeDesign, designKeys, removeDesignFile, uploadDesignFile } from "@/lib/design/api";
import { logoKey } from "@/lib/design/html";
import { COLOR, type Brand, type BrandChanges } from "@/lib/design/types";

const TEXTS = [
  ["about", "About", "What the business does, who it's for and how it should feel."],
  ["voice", "Tone of voice", "How it talks. Give examples of what it would and wouldn't say."],
  ["layout", "Look and layout", "Spacing, corners, shadows, buttons, icons and pictures."],
  ["rules", "Dos and don'ts", "What every design must do, and what it must never do."],
] as const;

/** What a list looks like without rows left empty. */
const filled = <T extends { name: string }>(list: T[]) => list.filter((x) => Object.values(x).some((v) => v.trim()));

function problemIn(b: Brand): string | null {
  const color = b.colors.find((c) => !c.name.trim() || !COLOR.test(c.value.trim()));
  if (color) return color.name.trim() ? `“${color.name}” needs a color such as #de4e34.` : "Every color needs a name.";
  if (b.fonts.some((f) => !f.name.trim())) return "Every font needs a name.";
  if (b.logos.some((l) => !l.name.trim())) return "Every logo needs a name.";
  if (b.logos.some((l) => /["')]/.test(l.name))) return "Leave quotes and brackets out of the names of logos.";
  if (new Set(b.logos.map((l) => logoKey(l.name))).size < b.logos.length) return "Two logos have the same name.";
  return null;
}

/** The brand, which Claude reads before it designs anything. */
export function BrandView() {
  const { activeOrg } = useShell();
  const writable = useLevel("design") === 2;
  const queryClient = useQueryClient();
  const { data, isPending, isError } = useBrand(activeOrg.id);
  // Only what was changed here, so what someone else saves meanwhile stays.
  const [changes, setChanges] = useState<BrandChanges>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const dirty = Object.keys(changes).length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const brand = data && { ...data, ...changes };
  const change = (c: BrandChanges) => setChanges((now) => ({ ...now, ...c }));

  async function save() {
    const send: BrandChanges = { ...changes };
    if (send.colors) send.colors = filled(send.colors).map((c) => ({ ...c, value: c.value.trim() }));
    if (send.fonts) send.fonts = filled(send.fonts);
    const problem = problemIn({ ...brand!, ...send });
    if (problem) return void toast.error(problem);
    setSaving(true);
    const res = await changeDesign("save_brand", { p_org: activeOrg.id, p_changes: send });
    if (res.error === null) {
      const kept = new Set(send.logos?.map((l) => l.path));
      if (send.logos) data!.logos.filter((l) => !kept.has(l.path)).forEach((l) => void removeDesignFile(l.path));
      await queryClient.invalidateQueries({ queryKey: designKeys.brand(activeOrg.id) });
      setChanges({});
      toast.success("Brand saved");
    } else toast.error(res.error);
    setSaving(false);
  }

  async function addLogo(file: File) {
    setUploading(true);
    try {
      const path = await uploadDesignFile(file, activeOrg.id);
      const name = file.name.replace(/\.[^.]+$/, "").replace(/["')(]/g, "").slice(0, 100);
      setChanges((now) => ({ ...now, logos: [...(now.logos ?? data!.logos), { name, path, use: "" }] }));
    } catch (e) {
      toast.error((e as Error).message);
    }
    setUploading(false);
  }

  const put = <T,>(list: T[], at: number, part: Partial<T>) => list.map((x, i) => (i === at ? { ...x, ...part } : x));
  const without = <T,>(list: T[], at: number) => list.filter((_, i) => i !== at);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        text="Claude reads this before it designs anything for you."
        action={
          brand && writable && (
            <>
              {dirty && (
                <Button size="sm" variant="ghost" disabled={saving} onClick={() => setChanges({})}>
                  Discard
                </Button>
              )}
              <Button size="sm" disabled={!dirty || saving} onClick={save}>
                {saving && <Loader2 className="animate-spin" />} {dirty || saving ? "Save changes" : "Saved"}
              </Button>
            </>
          )
        }
      />
      <PageBody>
        {isPending ? (
          <Lines />
        ) : isError ? (
          <EmptyState title="Couldn't load the brand" text="Check your connection and reload the page." />
        ) : !brand ? (
          <NotSwitchedOn />
        ) : (
          <fieldset disabled={saving || !writable} className="space-y-6">
            <Section
              title="Logos"
              count={brand.logos.length}
              action={writable &&
                <PickFile accept="image/svg+xml,image/png,image/jpeg,image/webp,image/avif,image/gif" disabled={uploading || saving} onPick={addLogo}>
                  {uploading ? <Loader2 className="animate-spin" /> : <ImageUp />} Add a logo
                </PickFile>
              }
            >
              {brand.logos.length === 0 ? (
                <None>SVG works best: Claude can then see exactly how the logo is drawn.</None>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {brand.logos.map((l, i) => (
                    <li key={l.path} className="overflow-hidden rounded-xl border bg-card">
                      <Logo path={l.path} />
                      <div className="space-y-2 p-3">
                        <div className="flex gap-2">
                          <Input aria-label="Name of the logo" maxLength={100} value={l.name} onChange={(e) => change({ logos: put(brand.logos, i, { name: e.target.value }) })} />
                          {writable && <Remove what={l.name || "logo"} onClick={() => change({ logos: without(brand.logos, i) })} />}
                        </div>
                        <Input aria-label="When to use the logo" placeholder="When to use it" maxLength={500} value={l.use} onChange={(e) => change({ logos: put(brand.logos, i, { use: e.target.value }) })} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Colors" count={brand.colors.length} action={writable && <Add onClick={() => change({ colors: [...brand.colors, { name: "", value: "", use: "" }] })}>Add a color</Add>}>
              {brand.colors.length === 0 ? (
                <None>Add the main color first, then backgrounds, text and accents.</None>
              ) : (
                <ul className={listClass}>
                  {brand.colors.map((c, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-2 p-3">
                      <label
                        title="Pick a color"
                        className="relative size-8 shrink-0 cursor-pointer has-disabled:cursor-default overflow-hidden rounded-lg border focus-within:ring-3 focus-within:ring-ring/50"
                        style={{ background: COLOR.test(c.value.trim()) ? c.value : "repeating-conic-gradient(var(--muted) 0 25%, var(--border) 0 50%) 0 0/12px 12px" }}
                      >
                        <input
                          type="color"
                          aria-label={`Pick ${c.name || "a color"}`}
                          className="absolute inset-0 size-full cursor-pointer opacity-0"
                          value={/^#[0-9a-f]{6}$/i.test(c.value) ? c.value : "#000000"}
                          onChange={(e) => change({ colors: put(brand.colors, i, { value: e.target.value }) })}
                        />
                      </label>
                      <Input aria-label="Name of the color" placeholder="Name" maxLength={100} className="w-36" value={c.name} onChange={(e) => change({ colors: put(brand.colors, i, { name: e.target.value }) })} />
                      <Input aria-label="Value of the color" placeholder="#de4e34" maxLength={100} spellCheck={false} className="w-32 font-mono" value={c.value} onChange={(e) => change({ colors: put(brand.colors, i, { value: e.target.value }) })} />
                      <Input aria-label="What the color is for" placeholder="What it's for, such as buttons" maxLength={500} className="min-w-40 flex-1" value={c.use} onChange={(e) => change({ colors: put(brand.colors, i, { use: e.target.value }) })} />
                      {writable && <Remove what={c.name || "color"} onClick={() => change({ colors: without(brand.colors, i) })} />}
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Fonts" count={brand.fonts.length} action={writable && <Add onClick={() => change({ fonts: [...brand.fonts, { name: "", use: "" }] })}>Add a font</Add>}>
              {brand.fonts.length === 0 ? (
                <None>Say which font is for headings and which is for text, with sizes and weights.</None>
              ) : (
                <ul className={listClass}>
                  {brand.fonts.map((f, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-2 p-3">
                      <Input aria-label="Name of the font" placeholder="Inter" maxLength={100} className="w-48" value={f.name} onChange={(e) => change({ fonts: put(brand.fonts, i, { name: e.target.value }) })} />
                      <Input aria-label="What the font is for" placeholder="Headings, 600, 32 to 56 px" maxLength={500} className="min-w-40 flex-1" value={f.use} onChange={(e) => change({ fonts: put(brand.fonts, i, { use: e.target.value }) })} />
                      {writable && <Remove what={f.name || "font"} onClick={() => change({ fonts: without(brand.fonts, i) })} />}
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {TEXTS.map(([field, title, hint]) => (
              <Section key={field} title={title}>
                <Textarea aria-label={title} placeholder={hint} maxLength={10000} className="min-h-28 bg-card" value={brand[field]} onChange={(e) => change({ [field]: e.target.value })} />
              </Section>
            ))}
          </fieldset>
        )}
      </PageBody>
    </div>
  );
}

function Logo({ path }: { path: string }) {
  const { data, isError } = useFile(path);
  return (
    // Halves, so that both a dark and a white logo can be seen.
    <div className="flex h-28 items-center justify-center border-b bg-[linear-gradient(90deg,#ffffff_50%,#1c1c1a_50%)]">
      {data ? (
        <>
          {["", "dark"].map((side) => (
            <span key={side} className="flex h-full w-1/2 items-center justify-center p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={data} alt="" className="max-h-full max-w-full object-contain" />
            </span>
          ))}
        </>
      ) : (
        <Blank failed={isError} />
      )}
    </div>
  );
}

const None = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>
);

const Add = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <Button type="button" size="sm" variant="outline" onClick={onClick}>
    <Plus /> {children}
  </Button>
);

const Remove = ({ what, onClick }: { what: string; onClick: () => void }) => (
  <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${what}`} title="Remove" className="text-muted-foreground hover:text-destructive" onClick={onClick}>
    <Trash2 />
  </Button>
);
