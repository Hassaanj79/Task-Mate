import { ActivitiesScreen } from "@/components/crm/activities-screen";
import type { Filter, Preset } from "@/components/crm/toolbar";
import { todayKey } from "@/lib/dates";
import { ACTIVITY, PAGE_SIZE } from "@/lib/crm/labels";
import { accepted, addedFilter, loadViews, orEmpty, ownerFilter, pageNumber, readSearch, type Search } from "@/lib/crm/pages";
import { listActivitiesInput, type ListActivities } from "@/lib/crm/schemas";
import { listActivities } from "@/lib/crm/service";
import { crmSession } from "@/lib/crm/session";

export default async function ActivitiesPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug }, search] = await Promise.all([params, readSearch(searchParams)]);
  const { ctx } = await crmSession(orgSlug);
  const page = pageNumber(search);
  const input = accepted<ListActivities>(listActivitiesInput, search);
  const [{ data, total }, views, owner] = await Promise.all([
    orEmpty(
      listActivities(ctx, {
        ...input,
        // What's still to do reads best with the most urgent on top.
        ...(input.done === false && { sort: "due" as const }),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }),
    ),
    loadViews(ctx, "activities"),
    ownerFilter(ctx, "Follow-up for"),
  ]);
  const filters: Filter[] = [
    { key: "type", label: "Type", options: Object.entries(ACTIVITY).map(([value, label]) => ({ value, label })) },
    owner,
    addedFilter(),
  ];
  const today = todayKey();
  const presets: Preset[] = [
    { label: "All", params: {} },
    { label: "My to-dos", params: { done: "false", owner: "me" } },
    { label: "Due", params: { done: "false", due_to: today } },
    { label: "Everyone's to-dos", params: { done: "false" } },
    { label: "Done", params: { done: "true" } },
  ];
  return (
    <ActivitiesScreen
      activities={data}
      total={total}
      page={page}
      filters={filters}
      presets={presets}
      views={views}
    />
  );
}
