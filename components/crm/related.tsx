"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useCrm } from "@/components/crm/crm-context";
import { TextLink } from "@/components/crm/parts";
import { RecordDialog, type FormKind, type Preset } from "@/components/crm/record-dialog";
import { Button } from "@/components/ui/button";

export type RelatedList = {
  kind: FormKind;
  title: string;
  rows: { id: string; name: string; note: string }[];
  total: number;
  /** What a new one starts with; none hides the button. */
  preset?: Preset;
  /** The full list, when there are more. */
  more?: string;
};

const PATH = { company: "companies", contact: "contacts", deal: "deals" };

export function Related({ list }: { list: RelatedList }) {
  const { orgSlug } = useCrm();
  const [adding, setAdding] = useState(false);
  return (
    <section aria-label={list.title}>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-xs font-semibold text-muted-foreground">
          {list.title}
          {list.total > 0 && ` (${list.total.toLocaleString("en-US")})`}
        </h2>
        {list.preset && (
          <Button variant="ghost" size="icon-xs" aria-label={`New ${list.kind}`} onClick={() => setAdding(true)}>
            <Plus />
          </Button>
        )}
      </div>
      {list.rows.length === 0 && <p className="text-[13px] text-muted-foreground">None</p>}
      <ul className="space-y-1.5">
        {list.rows.map((r) => (
          <li key={r.id} className="text-[13px]">
            <p className="truncate">
              <TextLink href={`/${orgSlug}/crm/${PATH[list.kind]}/${r.id}`}>{r.name}</TextLink>
            </p>
            {r.note && <p className="truncate text-xs text-muted-foreground">{r.note}</p>}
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
