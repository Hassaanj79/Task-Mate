"use client";

import { useQuery } from "@tanstack/react-query";
import { format, isThisYear, isToday } from "date-fns";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useSupport } from "@/components/support/support-context";
import { useChat } from "@/components/chat/chat-context";
import { fetchArticles, fetchAway, fetchMacros, fetchSites, fetchTags, supportKeys } from "@/lib/support/api";
import type { Priority, Visitor } from "@/lib/support/types";
import { initials } from "@/lib/format";
import { canEdit } from "@/lib/rbac";
import { cn } from "@/lib/utils";

/** What a visitor is called; the database does the same (support_called). */
export const called = (v: Pick<Visitor, "name" | "email">) => v.name?.trim() || v.email || "A visitor";

export function VisitorFace({ id, name, className }: { id: string; name: string; className?: string }) {
  return (
    <Avatar className={cn("size-8", className)}>
      <AvatarFallback person={id} className="text-xs">{name === "A visitor" ? "?" : initials(name, name)}</AvatarFallback>
    </Avatar>
  );
}

/** One group of settings. */
export function Box({ title, text, children }: { title: string; text?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border bg-card p-4 md:p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {text && <p className="mt-0.5 max-w-[70ch] text-[13px] text-pretty text-muted-foreground">{text}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

/** As short as it goes: "now", "5m", "3h", "Mar 4". */
export function ago(iso: string, now: number) {
  const at = new Date(iso);
  const minutes = Math.floor((now - at.getTime()) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (isToday(at) || minutes < 6 * 60) return `${Math.floor(minutes / 60)}h`;
  return format(at, isThisYear(at) ? "MMM d" : "MMM d, yyyy");
}

/** How long something took: "45 s", "12 min", "3 h", "2 days". */
export function took(seconds: number | null) {
  if (seconds === null) return "–";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 48 * 3600) return `${(seconds / 3600).toFixed(seconds < 36_000 ? 1 : 0).replace(/\.0$/, "")} h`;
  return `${Math.round(seconds / 86_400)} days`;
}

export const FACES = ["", "😠", "🙁", "😐", "🙂", "😍"];
export const RATINGS = ["", "Terrible", "Bad", "OK", "Good", "Great"];

export const PRIORITIES: Priority[] = ["urgent", "high", "normal", "low"];
/** The more urgent, the more bars and the warmer the colour. */
export const PRIORITY: Record<Priority, { label: string; tone: string; bars: number }> = {
  urgent: { label: "Urgent", tone: "red", bars: 4 },
  high: { label: "High", tone: "amber", bars: 3 },
  normal: { label: "Normal", tone: "blue", bars: 2 },
  low: { label: "Low", tone: "slate", bars: 1 },
};
export function PrioritySignal({ value, className }: { value: Priority; className?: string }) {
  const { tone, bars } = PRIORITY[value];
  return (
    <svg data-tone={tone} viewBox="0 0 16 16" aria-hidden className={cn("size-4 shrink-0", className)}>
      {[0, 1, 2, 3].map((i) => <rect key={i} x={1 + i * 3.75} y={11 - i * 3} width={2.75} height={4 + i * 3} rx={0.9} fill="var(--tone-ink)" opacity={i < bars ? 1 : 0.25} />)}
    </svg>
  );
}
/** Nothing for a normal one: that's most of them. */
export function PriorityMark({ value }: { value: Priority | undefined }) {
  if (!value || value === "normal") return null;
  const { label, tone } = PRIORITY[value];
  return <span data-tone={tone} className="tone-soft flex items-center gap-1 rounded-full px-1.5 leading-5 font-medium"><PrioritySignal value={value} className="size-3" />{label}</span>;
}

const SETUP = { staleTime: 60_000 };
export function useSites() {
  const { orgId } = useSupport();
  return useQuery({ queryKey: supportKeys.sites(orgId), queryFn: () => fetchSites(orgId), ...SETUP });
}
export function useMacros(enabled = true) {
  const { orgId } = useSupport();
  return useQuery({ queryKey: supportKeys.macros(orgId), queryFn: () => fetchMacros(orgId), enabled, ...SETUP });
}
export function useArticles(enabled = true) {
  const { orgId } = useSupport();
  return useQuery({ queryKey: supportKeys.articles(orgId), queryFn: () => fetchArticles(orgId), enabled, ...SETUP });
}
export function useAway() {
  const { orgId } = useSupport();
  return useQuery({ queryKey: supportKeys.away(orgId), queryFn: () => fetchAway(orgId), ...SETUP });
}
export function useTags(enabled = true) {
  const { orgId } = useSupport();
  return useQuery({ queryKey: supportKeys.tags(orgId), queryFn: () => fetchTags(orgId), enabled, ...SETUP });
}
/** Those who can answer. */
export function useTeam() {
  const { people, nameOf } = useChat();
  return people.filter((p) => canEdit(p, "support")).sort((a, b) => nameOf(a.id).localeCompare(nameOf(b.id)));
}
