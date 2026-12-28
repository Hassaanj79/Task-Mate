"use client";

import { useEffect, useState } from "react";
import { useCrm } from "@/components/crm/crm-context";
import { ProductLines, right, sentLines, toLines, type Line } from "@/components/crm/deal-products";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { productsInDeal } from "@/lib/actions/crm";
import { isStripeLink } from "@/lib/crm/deal-products";
import type { Deal, Stage } from "@/lib/crm/service";

type Winning = Pick<Deal, "id" | "stage" | "properties" | "products">;
type To = Pick<Stage, "kind"> | undefined;

/** Whether moving to this stage wins a deal that wasn't won yet. */
export const wins = (deal: Partial<Winning>, to: To) => to?.kind === "won" && deal.stage?.kind !== "won";
/** Whether something has to be asked first. Deals in a list come without their products, so for those it always is. */
export const asksToWin = (deal: Partial<Winning>, to: To) =>
  wins(deal, to) && !(deal.properties?.stripe_url && deal.products?.length);

/** What winning a deal changes besides its stage. */
export type Won = { properties: { stripe_url: string }; products?: ReturnType<typeof sentLines> };

/** Asks for the products and the Stripe link before a deal is won. Render it only while it's open. */
export function WinDialog({
  deal,
  stage,
  busy,
  onMove,
  onClose,
}: {
  deal: Winning;
  stage: { name: string };
  busy?: boolean;
  onMove: (won: Won) => void;
  onClose: () => void;
}) {
  const { orgSlug, products: sold } = useCrm();
  const [link, setLink] = useState(String(deal.properties.stripe_url ?? ""));
  // Those the deal has already; null until they're loaded.
  const [saved, setSaved] = useState<Line[] | null>(deal.products ? toLines(deal.products) : null);
  const [edited, setEdited] = useState<Line[] | null>(null);
  const lines = edited ?? saved;
  const [linesError, setLinesError] = useState<string | null>(null);
  const load = sold !== null && saved === null;
  useEffect(() => {
    if (!load) return;
    let current = true;
    void productsInDeal(orgSlug, deal.id).then((result) => {
      if (!current) return;
      if (result.error === null) setSaved(toLines(result.data));
      else setLinesError(result.error);
    });
    return () => {
      current = false;
    };
  }, [load, orgSlug, deal.id]);
  const [wrong, setWrong] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* It can be opened from a table row, which has a click of its own. */}
      <DialogContent className="max-h-[90dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const linkOk = isStripeLink(link);
            setWrong(!linkOk);
            const problem =
              sold === null
                ? null
                : !lines?.length
                  ? "Add at least one product."
                  : lines.every(right)
                    ? null
                    : "Check the quantity and price: a whole number, and a price with at most two decimals.";
            setLinesError(problem);
            if (!linkOk || problem) return;
            // Only what changed: sending products sets the amount to their total.
            const changed = edited && JSON.stringify(edited) !== JSON.stringify(saved);
            onMove({ properties: { stripe_url: link.trim() }, ...(changed && { products: sentLines(edited) }) });
          }}
        >
          <DialogHeader>
            <DialogTitle>Move to {stage.name}</DialogTitle>
            <DialogDescription>A won deal needs what was sold and the Stripe link of the sale.</DialogDescription>
          </DialogHeader>
          {sold !== null && (
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-sm font-medium">
                Products<span className="text-destructive"> *</span>
              </legend>
              {lines ? (
                <ProductLines
                  lines={lines}
                  onChange={(next) => {
                    setEdited(next);
                    setLinesError(null);
                  }}
                />
              ) : (
                !linesError && <p className="text-[13px] text-muted-foreground">Loading…</p>
              )}
              {linesError && (
                <p role="alert" className="mt-1.5 text-sm text-destructive">
                  {linesError}
                </p>
              )}
            </fieldset>
          )}
          <div className="grid gap-1.5">
            <label htmlFor="win-stripe" className="text-sm font-medium">
              Stripe link<span className="text-destructive"> *</span>
            </label>
            <Input
              id="win-stripe"
              type="url"
              autoFocus
              autoComplete="off"
              maxLength={2000}
              placeholder="https://dashboard.stripe.com/…"
              value={link}
              aria-invalid={wrong}
              aria-describedby={wrong ? "win-stripe-error" : undefined}
              onChange={(e) => {
                setLink(e.target.value);
                setWrong(false);
              }}
            />
            {wrong && (
              <p id="win-stripe-error" role="alert" className="text-sm text-destructive">
                Paste a link that starts with https:// and is on stripe.com.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || (sold !== null && !lines)}>
              Mark as won
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
