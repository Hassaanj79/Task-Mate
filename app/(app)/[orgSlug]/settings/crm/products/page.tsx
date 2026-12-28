import { redirect } from "next/navigation";
import { CrmGate } from "@/components/crm/crm-gate";
import { NotReady } from "@/components/crm/not-ready";
import { ProductSettings } from "@/components/crm/product-settings";
import { SettingsLayout } from "@/components/settings/settings-layout";
import { productsIfReady } from "@/lib/crm/products";
import { crmSession } from "@/lib/crm/session";

export default async function ProductsPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const { ctx, isAdmin } = await crmSession(orgSlug);
  if (!isAdmin) redirect(`/${orgSlug}`);
  const products = await productsIfReady(ctx);
  return (
    <SettingsLayout>
      <CrmGate orgSlug={orgSlug}>
        {products ? <ProductSettings products={products} /> : <NotReady what="Products" migration="0064" />}
      </CrmGate>
    </SettingsLayout>
  );
}
