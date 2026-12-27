import { EmptyState } from "@/components/app/empty-state";
import { ChangeItem } from "@/components/crm/changes";
import { Pages } from "@/components/crm/pages-nav";
import { Toolbar } from "@/components/crm/toolbar";
import { ENTITY, PAGE_SIZE } from "@/lib/crm/labels";
import { accepted, namesIn, orEmpty, ownerFilter, pageNumber, readSearch, type Search } from "@/lib/crm/pages";
import { listChangesInput, type ListChanges } from "@/lib/crm/schemas";
import { listChanges } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

export default async function ChangesPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx } = await crmSession(orgSlug);
  const page = pageNumber(search);
  const [{ data, total }, person] = await Promise.all([
    orEmpty(
      listChanges(ctx, {
        ...accepted<ListChanges>(listChangesInput, search),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }),
    ),
    ownerFilter(ctx, "Changed by"),
  ]);
  const names = await namesIn(ctx, data);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar
        summary={`${total.toLocaleString("en-US")} ${total === 1 ? "change" : "changes"}`}
        filters={[
          {
            ...person,
            key: "person",
            options: person.options.map((o) => (o.value === "none" ? { ...o, label: "The system" } : o)),
          },
          {
            key: "entity",
            label: "What",
            options: Object.entries(ENTITY).map(([value, label]) => ({
              value,
              label: label[0].toUpperCase() + label.slice(1),
            })),
          },
        ]}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
        <div className="mx-auto max-w-3xl">
          {data.length === 0 ? (
            <EmptyState title="No changes found" />
          ) : (
            <div className="divide-y rounded-xl border bg-card px-4 py-1">
              {data.map((c) => (
                <ChangeItem key={c.id} change={c} names={names} base={`/${orgSlug}/crm`} withRecord />
              ))}
            </div>
          )}
        </div>
      </div>
      <Pages page={page} pages={Math.ceil(total / PAGE_SIZE)} />
    </div>
  );
}
