"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Palette, Plus, Search } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { Lines } from "@/components/app/screen-skeleton";
import { Chip } from "@/components/app/section";
import { useLevel, useShell } from "@/components/app/shell-context";
import { DesignDialog } from "@/components/design/design-dialog";
import { FigmaIcon } from "@/components/design/figma-icon";
import { DesignThumb } from "@/components/design/preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { designKeys, fetchDesigns } from "@/lib/design/api";
import { KIND_IDS, KINDS, type Design, type DesignKind } from "@/lib/design/types";
import { relativeTime } from "@/lib/format";

const TABS = [
  ["all", "All"],
  ["approved", "Approved"],
  ["draft", "Drafts"],
  ["old", "Old"],
] as const;

/** The library of designs. */
export function DesignsView() {
  const { activeOrg, activeSlug } = useShell();
  const writable = useLevel("design") === 2;
  const router = useRouter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("all");
  const [kind, setKind] = useState<DesignKind | "all">("all");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const { data, isPending, isError } = useQuery({
    queryKey: designKeys.list(activeOrg.id),
    queryFn: () => fetchDesigns(activeOrg.id),
    // Claude adds to it while the page is open.
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });

  const q = search.trim().toLowerCase();
  const rows = (data ?? []).filter(
    (d) =>
      // Old ones are kept out of the way.
      (tab === "all" ? d.status !== "old" : d.status === tab) &&
      (kind === "all" || d.kind === kind) &&
      (!q || `${d.title} ${d.notes}`.toLowerCase().includes(q)),
  );
  const add = writable && (
    <Button size="sm" onClick={() => setAdding(true)}>
      <Plus /> New design
    </Button>
  );

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        nav={
          data &&
          TABS.map(([id, name]) => (
            <Chip key={id} active={tab === id} onClick={() => setTab(id)}>
              {name}
            </Chip>
          ))
        }
        action={
          data && (
            <>
              <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <SelectTrigger size="sm" aria-label="Type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  {KIND_IDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {KINDS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="relative w-40 sm:w-56">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Find a design"
                  placeholder="Find a design"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8"
                />
              </div>
              {add}
            </>
          )
        }
      />
      <PageBody width="full">
        {isPending ? (
          <Lines />
        ) : isError ? (
          <EmptyState title="Couldn't load the designs" text="Check your connection and reload the page." />
        ) : data === null ? (
          <NotSwitchedOn />
        ) : data.length === 0 ? (
          <EmptyState
            title="No designs yet"
            text={writable ? "Add what you have, then approve the best ones. Claude reads the brand and the approved designs before it makes something new, and saves the result here as a draft." : "Designs show up here once someone adds them."}
          >
            {add}
            <Button size="sm" variant="outline" asChild>
              <Link href={`/${activeSlug}/design/brand`}>
                <Palette /> {writable ? "Fill in the brand" : "See the brand"}
              </Link>
            </Button>
          </EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState title="Nothing found" text="Try another tab, type or word." />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((d) => (
              <li
                key={d.id}
                className="relative overflow-hidden rounded-xl border bg-card transition focus-within:ring-3 focus-within:ring-ring/40 hover:border-border-strong hover:shadow-md"
              >
                <DesignThumb design={d} />
                <div className="space-y-1 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/${activeSlug}/design/${d.id}`}
                      className="min-w-0 flex-1 truncate text-sm font-medium outline-none after:absolute after:inset-0"
                    >
                      {d.title}
                    </Link>
                    <StatusBadge design={d} />
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    {d.figma_url && <FigmaIcon className="size-3.5" />}
                    <span className="truncate">
                      {KINDS[d.kind]} · {relativeTime(d.updated_at)}
                    </span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </PageBody>
      {adding && (
        <DesignDialog
          orgId={activeOrg.id}
          onClose={() => setAdding(false)}
          onSaved={(id) => {
            void queryClient.invalidateQueries({ queryKey: designKeys.list(activeOrg.id) });
            router.push(`/${activeSlug}/design/${id}`);
          }}
        />
      )}
    </div>
  );
}

export const NotSwitchedOn = () => (
  <EmptyState
    title="Design isn't switched on yet"
    text="The database update for it (0073_design.sql) still has to be applied."
  />
);

export function StatusBadge({ design: { status } }: { design: Design }) {
  const [tone, name] = ({ approved: ["green", "Approved"], draft: ["amber", "Draft"], old: ["slate", "Old"] } as const)[status];
  return (
    <span data-tone={tone} className="tone-soft shrink-0 rounded-full px-2 py-0.5 text-xs font-medium">
      {name}
    </span>
  );
}
