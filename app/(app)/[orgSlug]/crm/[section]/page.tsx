import { notFound } from "next/navigation";
import type { Filter } from "@/components/crm/toolbar";
import { ListView } from "@/components/crm/list-view";
import { LIFECYCLE, PAGE_SIZE } from "@/lib/crm/labels";
import { accepted, addedFilter, loadViews, orEmpty, OWNER_PRESETS, ownerFilter, pageNumber, readSearch, type Search } from "@/lib/crm/pages";
import {
  listCompaniesInput,
  listContactsInput,
  type ListCompanies,
  type ListContacts,
} from "@/lib/crm/schemas";
import { listCompanies, listContacts } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

const KIND: Filter = {
  key: "lifecycle",
  label: "Kind",
  options: Object.entries(LIFECYCLE).map(([value, label]) => ({ value, label })),
};

export default async function CrmListPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string; section: string }>;
  searchParams: Search;
}) {
  const { orgSlug, section } = await params;
  if (section !== "leads" && section !== "contacts" && section !== "companies") notFound();
  const [{ ctx }, search] = await Promise.all([crmSession(orgSlug), readSearch(searchParams)]);
  const page = pageNumber(search);
  const paging = { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };

  const load =
    section === "companies"
      ? listCompanies(ctx, { ...accepted<ListCompanies>(listCompaniesInput, search), ...paging })
      : listContacts(ctx, {
          ...accepted<ListContacts>(listContactsInput, search),
          ...(section === "leads" && { lifecycle: "lead" as const }),
          ...paging,
        });
  const [{ data, total }, views, owner] = await Promise.all([
    orEmpty<{ data: unknown[]; total: number }>(load),
    loadViews(ctx, section),
    ownerFilter(ctx),
  ]);

  const filters: Filter[] =
    section === "leads"
      ? [owner, addedFilter()]
      : section === "contacts"
        ? [KIND, owner, addedFilter()]
        : [
            KIND,
            owner,
            {
              key: "uses_getrepair",
              label: "Uses GetRepair",
              options: [
                { value: "true", label: "Yes" },
                { value: "false", label: "No" },
              ],
            },
            addedFilter(),
          ];
  return (
    <ListView
      key={section}
      section={section}
      rows={data as React.ComponentProps<typeof ListView>["rows"]}
      total={total}
      page={page}
      filters={filters}
      presets={
        section === "leads"
          ? OWNER_PRESETS
          : [
              OWNER_PRESETS[0],
              { label: "Customers", params: { lifecycle: "customer" } },
              { label: "Trialing", params: { lifecycle: "trialing" } },
              { label: "Leads", params: { lifecycle: "lead" } },
              ...OWNER_PRESETS.slice(1),
            ]
      }
      views={views}
    />
  );
}
