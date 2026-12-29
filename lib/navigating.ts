"use client";

import { useMemo, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// Where the app is going, from the click until the new page is on screen, so a
// skeleton can stand in for it right away.
//
// Don't add loading.tsx files for this. With one (Next 16.2.6 to 16.2.12), what
// a Server Action refreshes often stays off the screen until something else on
// the page changes, so a saved note looks lost.

type Going = { from: string; to: string };
let going: Going | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const key = (path: string, search: URLSearchParams) => `${path}?${search}`;

function set(next: Going | null) {
  clearTimeout(timer);
  going = next;
  // A page that sends people back to where they were never "arrives".
  if (next) timer = setTimeout(() => set(null), 20_000);
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined")
  window.addEventListener("screen-change", (e) => {
    const { url, type } = (e as CustomEvent<{ url: string; type: string }>).detail;
    const { pathname, search } = new URL(url, window.location.href);
    // Back and Forward show a page the browser still has.
    if (type === "traverse") set(null);
    else
      set({
        from: key(window.location.pathname, new URLSearchParams(window.location.search)),
        to: key(pathname, new URLSearchParams(search)),
      });
  });

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export type Place = { path: string; search: URLSearchParams };

/** The page on its way; null when there's none. */
export function useNavigating(): Place | null {
  const now = useSyncExternalStore(
    subscribe,
    () => going,
    () => null,
  );
  const here = key(usePathname(), new URLSearchParams(useSearchParams()));
  // Once the new page is here, `from` is no longer the current one.
  const to = now && now.from === here && now.to !== here ? now.to : null;
  return useMemo(() => {
    if (!to) return null;
    const at = to.indexOf("?");
    return { path: to.slice(0, at), search: new URLSearchParams(to.slice(at + 1)) };
  }, [to]);
}

/** The path to highlight in menus: where the app is going, or else where it is. */
export function useScreenPath(): string {
  const pathname = usePathname();
  return useNavigating()?.path ?? pathname;
}

export type Module = "crm" | "tasks" | "chat" | "support" | "design" | "settings";

/** Which part of the app a path belongs to, and which project if it's about one. */
export function placeOf(path: string): { module: Module; project: string | null } {
  const [, , area, id] = path.split("/");
  if (area === "crm" || area === "chat" || area === "support" || area === "design" || area === "settings") return { module: area, project: null };
  return { module: "tasks", project: (area === "projects" && id) || null };
}
