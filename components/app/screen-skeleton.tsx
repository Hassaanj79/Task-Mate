"use client";

import { useShell } from "@/components/app/shell-context";
import { ProjectIcon } from "@/components/project/project-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { placeOf, type Place } from "@/lib/navigating";
import { cn } from "@/lib/utils";

const times = (n: number, each: (i: number) => React.ReactNode) => Array.from({ length: n }, (_, i) => each(i));
/** Text of uneven length looks more like text. */
const WIDTHS = ["w-2/3", "w-1/2", "w-3/5", "w-2/5", "w-3/4"];

/** Stands in for a screen while it loads. `inner` leaves out the project's header, which stays. */
export function ScreenSkeleton({ place: { path, search }, inner }: { place: Place; inner: boolean }) {
  const [, , area = "", id = "", sub = ""] = path.split("/");
  const { module, project } = placeOf(path);

  let body: React.ReactNode;
  if (module === "crm") body = <CrmBody section={id} record={!!sub} list={search.get("view") === "list"} />;
  else if (module === "chat") body = <Chat />;
  else if (module === "settings") body = <Form />;
  else if (project) body = sub === "board" ? <Board /> : sub === "calendar" ? <Grid /> : <Rows />;
  else if (area === "" || area === "reports" || area === "workload") body = <Dashboard />;
  else body = <Rows narrow />;

  return (
    <div role="status" aria-label="Loading" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {project && !inner && <ProjectTop id={project} />}
      {body}
    </div>
  );
}

function ProjectTop({ id }: { id: string }) {
  const project = useShell().projects.find((p) => p.id === id);
  return (
    <div className="shrink-0 border-b px-6 pt-4 pb-3">
      <div className="flex h-8 items-center gap-2.5 text-xl font-semibold tracking-[-0.025em]">
        {project ? (
          <>
            <ProjectIcon icon={project.icon} className="size-[18px]" style={{ color: project.color ?? undefined }} />
            <span className="truncate">{project.name}</span>
          </>
        ) : (
          <Skeleton className="h-6 w-48" />
        )}
      </div>
      <div className="mt-3 flex gap-4">
        {times(4, (i) => (
          <Skeleton key={i} className="h-5 w-16" />
        ))}
      </div>
    </div>
  );
}

function CrmBody({ section, record, list }: { section: string; record: boolean; list: boolean }) {
  if (section === "" || section === "performance") return <Dashboard />;
  if (section === "dashboards" || section === "reports") return record ? <Dashboard /> : <Rows />;
  if (record) return <RecordBody />;
  return (
    <>
      <div className="shrink-0 space-y-3 border-b px-3 py-3 md:px-5">
        <div className="flex gap-2">
          {times(3, (i) => (
            <Skeleton key={i} className="h-7 w-20 rounded-full" />
          ))}
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-8 w-24 max-sm:hidden" />
          <Skeleton className="h-8 w-24 max-sm:hidden" />
        </div>
      </div>
      {section === "deals" && !list ? (
        <Board />
      ) : section === "activities" || section === "changes" ? (
        <Rows narrow />
      ) : (
        <Table />
      )}
    </>
  );
}

function Table() {
  return (
    <div className="flex-1 overflow-hidden bg-card">
      {times(16, (i) => (
        <div key={i} className="flex h-11.5 items-center gap-4 border-b px-3 md:px-5">
          <Skeleton className="size-4 shrink-0" />
          <Skeleton className="size-7 shrink-0 rounded-lg" />
          <Skeleton className={cn("h-3.5 max-w-40", WIDTHS[i % 5])} />
          <div className="ml-auto flex w-3/5 gap-8 max-md:hidden">
            {times(4, (j) => (
              <Skeleton key={j} className="h-3.5 flex-1" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The lines of a list or an activity log. */
export function Lines({ count = 6 }: { count?: number }) {
  return (
    <div className="divide-y rounded-xl border bg-card px-4">
      {times(count, (i) => (
        <div key={i} className="flex gap-3 py-4">
          <Skeleton className="size-7 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2 pt-0.5">
            <Skeleton className={cn("h-3.5", WIDTHS[i % 5])} />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

const Rows = ({ narrow = false }: { narrow?: boolean }) => (
  <div className={cn("w-full flex-1 overflow-hidden p-4 md:p-6", narrow && "mx-auto max-w-3xl")}>
    <Lines count={9} />
  </div>
);

const Board = () => (
  <div className="flex flex-1 gap-2.5 overflow-hidden p-3 md:p-5">
    {[4, 5, 3, 2, 4].map((cards, i) => (
      <div key={i} className="w-62 shrink-0 space-y-2 rounded-xl bg-secondary/60 p-2">
        <Skeleton className="mx-1 mt-1 mb-4 h-4 w-28" />
        {times(cards, (j) => (
          <div key={j} className="space-y-3 rounded-lg border bg-card p-3">
            <Skeleton className={cn("h-3.5", WIDTHS[(i + j) % 5])} />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    ))}
  </div>
);

const Chat = () => (
  <>
    <div className="flex h-12 shrink-0 items-center border-b bg-card px-3 md:px-5">
      <Skeleton className="h-4 w-32" />
    </div>
    <div className="flex flex-1 flex-col justify-end gap-5 overflow-hidden px-3 py-5 md:px-5">
      {times(7, (i) => (
        <div key={i} className="flex gap-3">
          <Skeleton className="size-8 shrink-0 rounded-[28%]" />
          <div className="flex-1 space-y-2 pt-0.5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className={cn("h-3.5 max-w-lg", WIDTHS[i % 5])} />
          </div>
        </div>
      ))}
    </div>
  </>
);

const Grid = () => (
  <div className="grid flex-1 grid-cols-7 gap-px overflow-hidden p-4 md:p-6">
    {times(35, (i) => (
      <div key={i} className="min-h-20 border p-2">
        <Skeleton className="size-4" />
      </div>
    ))}
  </div>
);

const Dashboard = () => (
  <div className="flex-1 space-y-4 overflow-hidden p-3 md:p-5">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {times(4, (i) => (
        <div key={i} className="space-y-3 rounded-xl border bg-card p-4">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-7 w-16" />
        </div>
      ))}
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      <Lines />
      <Lines />
    </div>
  </div>
);

const Form = () => (
  <div className="mx-auto w-full max-w-3xl flex-1 space-y-6 overflow-hidden px-4 py-8 md:px-8">
    <Skeleton className="h-6 w-40" />
    {times(4, (i) => (
      <div key={i} className="space-y-2">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-9 w-full" />
      </div>
    ))}
  </div>
);

const RecordBody = () => (
  <div className="flex-1 overflow-hidden">
    <div className="flex items-center gap-3 border-b bg-card px-3 py-4 md:px-5">
      <Skeleton className="size-11 rounded-xl" />
      <div className="space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-5 w-48" />
      </div>
    </div>
    <div className="grid gap-4 p-3 md:p-5 lg:grid-cols-[21rem_minmax(0,1fr)] 2xl:grid-cols-[24rem_minmax(0,1fr)]">
      <div className="space-y-5 rounded-xl border bg-card p-4">
        {times(8, (i) => (
          <div key={i} className="flex gap-6">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3.5 flex-1" />
          </div>
        ))}
      </div>
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-36 w-full rounded-xl" />
        <Lines count={4} />
      </div>
    </div>
  </div>
);
