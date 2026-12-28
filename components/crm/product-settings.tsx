"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/empty-state";
import { PageTitle } from "@/components/app/page-header";
import { ConfirmDelete } from "@/components/crm/confirm";
import { useCrm } from "@/components/crm/crm-context";
import { selectClass } from "@/components/crm/parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteProduct, saveProduct } from "@/lib/actions/crm";
import { BILLING, PER } from "@/lib/crm/deal-products";
import { money } from "@/lib/crm/labels";
import type { Product } from "@/lib/crm/types";

export function ProductSettings({ products }: { products: Product[] }) {
  const { orgSlug } = useCrm();
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);
  return (
    <div className="space-y-5">
      <PageTitle
        text="What you sell. Your team picks from this list on a deal. Changing a product here leaves deals that already have it as they are."
        action={
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus /> New product
          </Button>
        }
      />
      {products.length === 0 ? (
        <EmptyState title="No products yet" text="Add the plans and services you sell, with their prices." />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {products.map((p) => (
            <li key={p.id} className="flex items-center gap-2 py-2.5 pr-2 pl-4 text-[13.5px]">
              <span className="min-w-0 flex-1 font-medium break-words">{p.name}</span>
              <span className="tabular-nums">
                {money(p.price)}
                <span className="text-muted-foreground">{PER[p.billing]}</span>
              </span>
              <Button variant="ghost" size="icon-sm" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Delete ${p.name}`} onClick={() => setDeleting(p)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && <Editor product={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDelete
          title={`Delete ${deleting.name}?`}
          text="It can't be added to deals any more. Deals that have it keep it."
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            const { error } = await deleteProduct(orgSlug, deleting.id);
            if (error) toast.error(error);
          }}
        />
      )}
    </div>
  );
}

function Editor({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const { orgSlug } = useCrm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    const result = await saveProduct(orgSlug, product?.id ?? null, {
      name: form.get("name"),
      price: Number(form.get("price")),
      billing: form.get("billing"),
    });
    setBusy(false);
    if (result.error !== null) return setError(result.error);
    toast.success("Product saved");
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{product ? "Edit product" : "New product"}</DialogTitle>
            <DialogDescription className="sr-only">Its name, price and how it&apos;s paid.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="product-name">Name</Label>
            <Input id="product-name" name="name" required maxLength={200} autoFocus defaultValue={product?.name} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="product-price">Price (USD)</Label>
              <Input id="product-price" name="price" type="number" required min={0} max={999999999} step="0.01" defaultValue={product?.price} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="product-billing">Paid</Label>
              <select id="product-billing" name="billing" className={selectClass} defaultValue={product?.billing ?? "month"}>
                {Object.entries(BILLING).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
