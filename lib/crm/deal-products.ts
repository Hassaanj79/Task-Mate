import type { Billing, DealProduct } from "@/lib/crm/types";

// Shared by the server and the screens.

export const BILLING: Record<Billing, string> = { once: "One time", month: "Monthly", year: "Yearly" };
export const PER: Record<Billing, string> = { once: "", month: " / month", year: " / year" };

/** As the database checks it (migration 0064). */
export const isStripeLink = (text: string) => /^https:\/\/([a-z0-9-]+\.)*stripe\.com\/\S+$/i.test(text.trim());

export const productsText = (lines: DealProduct[]) =>
  lines.map((p) => `${p.quantity} × ${p.name} at $${p.price}${PER[p.billing] ?? ""}`).join(", ");
