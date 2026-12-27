"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { ScreenSkeleton } from "@/components/app/screen-skeleton";
import { useShell } from "@/components/app/shell-context";
import { placeOf, useNavigating } from "@/lib/navigating";

/**
 * Shows a skeleton of the next screen as soon as someone goes there. The one in
 * the shell covers everything; the one inside a project, with `project`, covers
 * what's below the project's header when that stays.
 */
export function Screen({ project = false, children }: { project?: boolean; children: React.ReactNode }) {
  const { orgs } = useShell();
  const pathname = usePathname();
  const search = useSearchParams();
  const next = useNavigating();

  let show = false;
  if (next) {
    const org = (path: string) => path.split("/")[1];
    const same = placeOf(next.path).project;
    const stays = !!same && same === placeOf(pathname).project && org(pathname) === org(next.path);
    const other =
      next.path !== pathname ||
      // The deals board and list share an address.
      (next.path.endsWith("/crm/deals") && next.search.get("view") !== search.get("view"));
    show = other && stays === project && orgs.some((o) => o.slug === org(next.path));
  }
  return (
    <>
      {show && next && <ScreenSkeleton place={next} inner={project} />}
      {/* Kept, so nothing is lost if the navigation is called off. */}
      <div className={show ? "hidden" : "contents"}>{children}</div>
    </>
  );
}
