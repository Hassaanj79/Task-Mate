"use client";

import { useState } from "react";
import Link from "next/link";
import { Package, X } from "lucide-react";
import { toast } from "sonner";
import { ToneIcon } from "@/components/app/tone-icon";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { Card } from "@/components/reports/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveRecord } from "@/lib/actions/crm";
import { PER } from "@/lib/crm/deal-products";
import { money } from "@/lib/crm/labels";
import type { DealProduct } from "@/lib/crm/types";
import { cn } from "@/lib/utils";

/** A product in a deal while it's being typed in. */
export type Line = Omit<DealProduct, "quantity" | "price"> & { quantity: string; price: string };

export const toLines = (products: DealProduct[]): Line[] =>
  products.map((p) => ({ ...p, quantity: String(p.quantity), price: String(p.price) }));
export const right = (l: Line) => /^[1-9]\d{0,4}$/.test(l.quantity) && /^\d{1,9}(\.\d{1,2})?$/.test(l.price);
const totalOf = (lines: Line[]) =>
  lines.reduce((n, l) => n + Number(l.quantity) * Math.round(Number(l.price) * 100), 0) / 100;
/** For saveRecord. */
export const sentLines = (lines: Line[]) =>
  lines.map((l) => ({ product: l.product_id, quantity: Number(l.quantity), price: Number(l.price) }));

/** The products of a deal. `done` says a change is finished, not halfway through typing. */
export function ProductLines({ lines, onChange }: { lines: Line[]; onChange: (lines: Line[], done: boolean) => void }) {
  const { orgSlug, isAdmin, products } = useCrm();
  const edit = (i: number, patch: Partial<Line>) => onChange(lines.map((l, at) => (at === i ? { ...l, ...patch } : l)), false);
  return (
    <div className="space-y-2.5 text-[13px]">
      {lines.length > 0 && (
        <ul className="divide-y">
          {lines.map((l, i) => (
            <li key={i} className="space-y-1.5 py-2 first:pt-0">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium" title={l.name}>
                  {l.name}
                </span>
                <span className="tabular-nums">
                  {right(l) ? money(totalOf([l])) : "–"}
                  <span className="text-muted-foreground">{PER[l.billing]}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground"
                  aria-label={`Remove ${l.name}`}
                  onClick={() => onChange(lines.filter((_, at) => at !== i), true)}
                >
                  <X />
                </Button>
              </div>
              <div className="flex items-center gap-1.5 text-muted-foreground">
                {(["quantity", "price"] as const).map((key) => (
                  <span key={key} className="contents">
                    {key === "price" && "× $"}
                    <Input
                      type="number"
                      required
                      min={key === "quantity" ? 1 : 0}
                      max={key === "quantity" ? 99999 : 999999999}
                      step={key === "quantity" ? 1 : 0.01}
                      aria-label={`${key === "quantity" ? "Quantity" : "Price"} of ${l.name}`}
                      className={cn("h-7 text-foreground tabular-nums", key === "quantity" ? "w-16" : "w-28")}
                      value={l[key]}
                      onChange={(e) => edit(i, { [key]: e.target.value })}
                      onBlur={() => onChange(lines, true)}
                      onKeyDown={(e) => e.key === "Enter" && onChange(lines, true)}
                    />
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {products?.length ? (
        <select
          aria-label="Add a product"
          className={selectClass}
          value=""
          disabled={lines.length >= 50}
          onChange={(e) => {
            const p = products.find((x) => x.id === e.target.value);
            if (p) onChange([...lines, ...toLines([{ product_id: p.id, name: p.name, billing: p.billing, quantity: 1, price: p.price }])], true);
          }}
        >
          <option value="">Add a product…</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {money(p.price)}
              {PER[p.billing]}
            </option>
          ))}
        </select>
      ) : (
        <p className="text-muted-foreground">
          There are no products to choose from yet.{" "}
          {isAdmin ? (
            <Link href={`/${orgSlug}/settings/crm/products`} className="font-medium text-primary hover:underline">
              Add your products
            </Link>
          ) : (
            "An admin can add them in the settings."
          )}
        </p>
      )}
    </div>
  );
}

/** The same, for who may only look. */
function ProductList({ products }: { products: DealProduct[] }) {
  if (products.length === 0) return <p className="text-[13px] text-muted-foreground">None</p>;
  return (
    <ul className="divide-y text-[13px]">
      {products.map((p, i) => (
        <li key={i} className="flex items-center gap-2 py-2 first:pt-0">
          <span className="min-w-0 flex-1 truncate font-medium" title={p.name}>{p.name}</span>
          <span className="text-muted-foreground tabular-nums">{p.quantity} × {money(p.price)}{PER[p.billing]}</span>
        </li>
      ))}
    </ul>
  );
}

/** What a deal sells, on its page and in the side panel. Changes are saved right away. */
export function DealProductsCard({
  id,
  products,
  plain = false,
  onChanged,
}: {
  id: string;
  products: DealProduct[];
  /** Without a frame, for the side panel. */
  plain?: boolean;
  onChanged?: () => void;
}) {
  const { orgSlug, canEdit } = useCrm();
  const saved = toLines(products);
  const now = JSON.stringify(saved);
  // What's on screen until the saved data arrives.
  const [draft, setDraft] = useState<Line[] | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [seen, setSeen] = useState(now);
  if (seen !== now) {
    setSeen(now);
    // Unless something else is being typed already.
    if (JSON.stringify(draft) === sent) setDraft(null);
  }
  const lines = draft ?? saved;

  async function change(next: Line[], done: boolean) {
    setDraft(next);
    if (!done) return;
    if (!next.every(right)) {
      toast.error("Check the quantity and price: a whole number, and a price with at most two decimals.");
      return;
    }
    const text = JSON.stringify(next);
    if (text === (sent ?? now)) return;
    setSent(text);
    const { error } = await saveRecord(orgSlug, "deal", id, { products: sentLines(next) });
    if (error) {
      toast.error(error);
      setDraft(null);
      setSent(null);
    } else onChanged?.();
  }

  const body = (
    <>
      {canEdit ? <ProductLines lines={lines} onChange={(next, done) => void change(next, done)} /> : <ProductList products={products} />}
      {lines.length > 0 && lines.every(right) && (
        <p className="mt-2.5 flex justify-between border-t pt-2.5 text-[13px] font-semibold">
          Total <span className="tabular-nums">{money(totalOf(lines))}</span>
        </p>
      )}
    </>
  );
  if (plain)
    return (
      <section aria-label="Products">
        <h3 className="mb-2 text-sm font-semibold">Products</h3>
        {body}
      </section>
    );
  return (
    <Card title="Products" subtitle="Their total becomes the deal's amount" icon={<ToneIcon icon={Package} tone="blue" />}>
      {body}
    </Card>
  );
}
