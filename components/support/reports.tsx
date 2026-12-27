"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/app/empty-state";
import { PageBody, PageHeader } from "@/components/app/page-header";
import { DashboardSkeleton } from "@/components/app/screen-skeleton";
import { CustomDates } from "@/components/reports/custom-dates";
import { count, shortDay } from "@/components/reports/format";
import { Card, ChartCard } from "@/components/reports/parts";
import { FACES, RATINGS, useSites } from "@/components/support/parts";
import { TeamPerformance } from "@/components/support/performance";
import { useSupport } from "@/components/support/support-context";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToday } from "@/components/views/use-project-view";
import { buckets, parsePeriod, PERIODS, sumInto } from "@/lib/reports";
import { callSupport, supportKeys } from "@/lib/support/api";
import { cn } from "@/lib/utils";

const ALL_SITES = "all";
export function SupportReports() {
  const { orgId, base } = useSupport();
  const path = usePathname();
  const params = new URLSearchParams(useSearchParams());
  function go(next: Record<string, string | null>) {
    const now = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(next)) {
      if (value) now.set(key, value);
      else now.delete(key);
    }
    window.history.replaceState(null, "", now.size ? `${path}?${now}` : path);
  }
  const { period, from, to } = parsePeriod(params, useToday());
  const sites = useSites();
  const [site, setSite] = useState(ALL_SITES);
  const { data, isError, isPlaceholderData, refetch } = useQuery({
    queryKey: [...supportKeys.all(orgId), "report", from, to, site],
    queryFn: async () => {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const { data, error } = await callSupport("support_report", { p_org: orgId, p_from: from, p_to: to, p_zone: zone, p_site: site === ALL_SITES ? null : site });
      if (error !== null) throw new Error(error);
      return data;
    },
    placeholderData: keepPreviousData,
  });
  const list = buckets({ from, to });
  const share = (n: number) => (data?.started ? `${Math.round((n / data.started) * 100)}%` : "–");

  return (
    <div className="flex h-full flex-col">
      <PageHeader text="How fast and how well the team answers, together and one by one.">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={period} onValueChange={(v) => go(v === "custom" ? { period: null, from, to } : { period: v, from: null, to: null })}>
            <SelectTrigger aria-label="Period"><SelectValue /></SelectTrigger>
            <SelectContent>{PERIODS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
          </Select>
          {period === "custom" && <CustomDates key={`${from}:${to}`} from={from} to={to} onChange={go} />}
          {(sites.data?.length ?? 0) > 1 && (
            <Select value={site} onValueChange={setSite}>
              <SelectTrigger aria-label="Website"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SITES}>All websites</SelectItem>
                {sites.data!.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <p className="text-[13px] text-muted-foreground">{shortDay(from)} – {shortDay(to)}</p>
        </div>
      </PageHeader>
      <PageBody width="wide" className={cn("transition-opacity", isPlaceholderData && "opacity-60")}>
        <TeamPerformance from={from} to={to} site={site === ALL_SITES ? null : site} person={params.get("person")} onPerson={(person) => go({ person })} />
        {isError ? (
          <EmptyState text="The report couldn't be loaded."><Button variant="outline" onClick={() => void refetch()}>Try again</Button></EmptyState>
        ) : !data ? (
          <DashboardSkeleton />
        ) : (
          <>
            <ChartCard
              title="New conversations" subtitle={`${count(data.started)} started, ${share(data.answered)} answered, ${list[0]?.from === list[0]?.to ? "per day" : "per week"}`} kind="bar" list={list} format={count} empty="Nobody wrote in this period."
              series={[{ name: "Conversations", color: "var(--tone)", values: sumInto(list, data.days, (d) => d.started) }]}
            />
              <Card title="What people said" subtitle="With their rating">
                {data.comments.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No comments in this period.</p> : (
                  <ul className="-mx-2">
                    {data.comments.map((c) => (
                      <li key={c.id}>
                        <Link href={`${base}?c=${c.id}`} className="flex gap-2.5 rounded-lg px-2 py-2 text-[13px] hover:bg-muted">
                          <span role="img" aria-label={RATINGS[c.rating]} className="text-lg leading-5">{FACES[c.rating]}</span><span className="min-w-0 break-words">{c.text}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
          </>
        )}
      </PageBody>
    </div>
  );
}
