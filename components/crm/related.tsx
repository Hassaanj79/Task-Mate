"use client";

import { useState, useTransition } from "react";
import { Building2, CircleDollarSign, Link2, Plus, Users, X } from "lucide-react";
import { ToneIcon } from "@/components/app/tone-icon";
import Link from "next/link";
import { useCrm } from "@/components/crm/crm-context";
import { Badge, TextLink } from "@/components/crm/parts";
import type { FormKind, Preset } from "@/components/crm/fields";
import { RecordDialog } from "@/components/crm/record-dialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RecordSearch } from "@/components/crm/link-picker";
import { saveRecord } from "@/lib/actions/crm";
import { toast } from "sonner";

export type RelatedList = {
  kind: FormKind;
  title: string;
  rows: { id: string; name: string; note: string }[];
  total: number;
  /** What a new one starts with; none hides the button. */
  preset?: Preset;
  /** What makes an existing one part of this list; none hides the button. */
  link?: { company_id: string } | { contact_id: string };
  /** The full list, when there are more. */
  more?: string;
};

const LOOK = {
  company: { icon: Building2, tone: "orange" },
  contact: { icon: Users, tone: "violet" },
  deal: { icon: CircleDollarSign, tone: "green" },
} as const;
const PATH = { company: "companies", contact: "contacts", deal: "deals" };

export function Related({ list }: { list: RelatedList }) {
  const { orgSlug } = useCrm();
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState(false);
  const [busy, start] = useTransition();
  const save = (id: string, input: object, done: string) =>
    start(async () => {
      const { error } = await saveRecord(orgSlug, list.kind, id, input);
      if (error) toast.error(error);
      else toast.success(done);
    });
  return (
    <section aria-label={list.title} className="rounded-xl border bg-card p-4">
      <div className="mb-2 flex min-h-6 items-center justify-between">
        <h2 className="flex items-center gap-2.5 text-sm font-semibold">
          <ToneIcon {...LOOK[list.kind]} />
          <span>
          {list.title}
          {list.total > 0 && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              {list.total.toLocaleString("en-US")}
            </span>
          )}
          </span>
        </h2>
        <span className="flex gap-0.5">
          {list.link && (
            <Popover open={linking} onOpenChange={setLinking}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground"
                  aria-label={`Link an existing ${list.kind}`}
                  disabled={busy}
                >
                  <Link2 /> Link existing
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 gap-0 p-0" align="end">
                <RecordSearch
                  kind={list.kind}
                  onPick={(r) => {
                    setLinking(false);
                    if (list.rows.some((row) => row.id === r.id)) toast(`${r.name} is already here`);
                    else save(r.id, list.link!, `${r.name} linked`);
                  }}
                />
                {list.kind === "contact" && (
                  <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                    A contact has one company. Someone from another company moves to this one.
                  </p>
                )}
              </PopoverContent>
            </Popover>
          )}
          {list.preset && (
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              aria-label={`New ${list.kind}`}
              onClick={() => setAdding(true)}
            >
              <Plus /> New
            </Button>
          )}
        </span>
      </div>
      {list.rows.length === 0 && <p className="text-[13px] text-muted-foreground">None</p>}
      <ul className="space-y-2.5">
        {list.rows.map((r) => (
          <li key={r.id} className="group/row flex items-center gap-2.5 text-[13px]">
            <Badge id={r.id} name={r.name} square={list.kind !== "contact"} />
            <div className="min-w-0 flex-1">
              <p className="truncate">
                <TextLink href={`/${orgSlug}/crm/${PATH[list.kind]}/${r.id}`}>{r.name}</TextLink>
              </p>
              {r.note && <p className="truncate text-xs text-muted-foreground">{r.note}</p>}
            </div>
            {list.link && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                aria-label={`Unlink ${r.name}`}
                title="Unlink; the record itself is kept"
                disabled={busy}
                onClick={() =>
                  save(r.id, Object.fromEntries(Object.keys(list.link!).map((k) => [k, null])), `${r.name} unlinked`)
                }
              >
                <X />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {list.more && list.total > list.rows.length && (
        <Link href={list.more} className="mt-1.5 block text-xs font-medium text-primary hover:underline">
          Show all
        </Link>
      )}
      {adding && <RecordDialog kind={list.kind} preset={list.preset} onClose={() => setAdding(false)} />}
    </section>
  );
}
