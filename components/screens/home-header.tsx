"use client";

import { useSyncExternalStore } from "react";
import { PageHeader } from "@/components/app/page-header";
import { useShell } from "@/components/app/shell-context";

const never = () => () => {};

/** Says hello by the clock of whoever is looking, which the server doesn't know. */
export function HomeHeader({ path }: { path?: string }) {
  const { profile } = useShell();
  const hour = useSyncExternalStore(never, () => new Date().getHours(), () => null);
  const name = profile?.full_name ?? profile?.email?.split("@")[0] ?? "there";
  const greeting =
    hour === null ? "Hello" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return (
    <PageHeader
      path={path}
      title={
        <>
          {greeting}, {name} <span aria-hidden>👋</span>
        </>
      }
      text={
        hour === null
          ? "\u00a0"
          : new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
      }
    />
  );
}
