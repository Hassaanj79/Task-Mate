import "server-only";
import { requireWrite, type ApiContext } from "@/lib/api/auth";
import { ApiError, invalid, notFound } from "@/lib/api/errors";
import { UUID } from "@/lib/api/service";
import type { DealProductInput, ProductInput } from "@/lib/crm/schemas";
import { crmError, ok } from "@/lib/crm/service";
import type { DealProduct, Product } from "@/lib/crm/types";

// What the workspace sells, and what's in a deal (migration 0064).

const COLUMNS = "id, name, price, billing";

export async function listProducts(ctx: ApiContext): Promise<{ data: Product[] }> {
  const rows = ok(await ctx.db.from("crm_products").select(COLUMNS).eq("org_id", ctx.orgId).order("name").limit(1000));
  return { data: rows.map((p) => ({ ...p, price: Number(p.price) })) };
}

/** For the screens; null before migration 0064. */
export async function productsIfReady(ctx: ApiContext): Promise<Product[] | null> {
  try {
    return (await listProducts(ctx)).data;
  } catch (e) {
    if (e instanceof ApiError && e.code === "not_configured") return null;
    throw e;
  }
}

export async function saveProduct(ctx: ApiContext, id: string | null, input: ProductInput) {
  requireWrite(ctx);
  if (!id) return ok(await ctx.db.from("crm_products").insert({ org_id: ctx.orgId, ...input }).select("id").single());
  const [saved] = ok(await ctx.db.from("crm_products").update(input).eq("org_id", ctx.orgId).eq("id", id).select("id"));
  if (!saved) throw notFound("Product");
  return saved;
}

export async function deleteProduct(ctx: ApiContext, id: string) {
  requireWrite(ctx);
  const gone = ok(await ctx.db.from("crm_products").delete().eq("org_id", ctx.orgId).eq("id", id).select("id"));
  if (gone.length === 0) throw notFound("Product");
}

/** What a deal sells; null before migration 0064. */
export async function productsOfDeal(ctx: ApiContext, id: string): Promise<DealProduct[] | null> {
  if (!UUID.test(id)) return [];
  const { data, error } = await ctx.db.from("crm_deals").select("products").eq("org_id", ctx.orgId).eq("id", id).maybeSingle();
  if (error?.code === "42703") return null;
  if (error) throw crmError(error);
  return data?.products ?? [];
}

/** The lines to store: names and prices come from the list, unless another price was agreed. */
export async function dealProducts(
  ctx: ApiContext,
  lines: DealProductInput[],
  before: DealProduct[] = [],
): Promise<{ products: DealProduct[]; total: number | null }> {
  if (lines.length === 0) return { products: [], total: null };
  const { data: list } = await listProducts(ctx);
  const products = lines.map(({ product, quantity, price }) => {
    const wanted = product.trim().toLowerCase();
    const found = list.find((p) => p.id === wanted) ?? list.find((p) => p.name.trim().toLowerCase() === wanted);
    // Already in the deal, but no longer on the list.
    const kept = found ? undefined : before.find((p) => p.product_id === wanted);
    if (!found && !kept)
      throw invalid(`There is no product "${product}". There are: ${list.map((p) => p.name).join(", ") || "none"}.`);
    const { name, billing } = found ?? kept!;
    return { product_id: found?.id ?? kept!.product_id, name, billing, quantity, price: price ?? (found ?? kept!).price };
  });
  const cents = products.reduce((n, p) => n + p.quantity * Math.round(p.price * 100), 0);
  return { products, total: cents / 100 };
}
