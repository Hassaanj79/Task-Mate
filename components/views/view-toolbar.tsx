"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ListFilter, Rows3, Search, X } from "lucide-react";
import { useExtras, useFields } from "@/components/views/use-extras";
import { useProject } from "@/components/project/project-context";
import { useSprints } from "@/components/sprints/use-sprints";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AssigneeAvatar, PriorityFlag } from "@/components/task/task-bits";
import { cn } from "@/lib/utils";
import { displayName } from "@/lib/format";
import { PRIORITIES } from "@/lib/constants";
import {
  CURRENT_SPRINT,
  DUE_FILTERS,
  DUE_LABEL,
  GROUPS,
  GROUP_LABEL,
  ME,
  NOBODY,
  NO_SPRINT,
  clearFilters,
  fieldOf,
  filterCount,
  isFacet,
  type FieldKey,
  type GroupBy,
  type ViewConfig,
} from "@/lib/view-config";
import type { Label, Profile, TaskStatus } from "@/lib/database.types";

export function ViewToolbar({
  view,
  setView,
  statuses,
  labels,
  members,
  grouping = false,
  shown,
  total,
  children,
}: {
  view: ViewConfig;
  setView: (next: Partial<ViewConfig>) => void;
  statuses: TaskStatus[];
  labels: Label[];
  members: Profile[];
  /** Whether this layout can be grouped. */
  grouping?: boolean;
  shown: number;
  total: number;
  /** Layout-specific controls, on the right. */
  children?: React.ReactNode;
}) {
  const count = filterCount(view);
  const { fields } = useFields();
  const { available } = useExtras();
  const { sprints, available: hasSprints } = useSprints(useProject().orgId);
  const facets = fields.filter(isFacet);
  const groupLabel =
    fieldOf(fields, view.group)?.name ??
    (view.group in GROUP_LABEL ? GROUP_LABEL[view.group as keyof typeof GROUP_LABEL] : "None");
  const active = count > 0 || view.search !== "";

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-6 py-2.5">
      <SearchBox value={view.search} onChange={(search) => setView({ search })} />

      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm">
            <ListFilter className="size-4" /> Filter
            {count > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                {count}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="max-h-[70vh] w-72 gap-3 overflow-y-auto">
          <Option
            on={view.hideDone}
            onClick={() => setView({ hideDone: !view.hideDone })}
          >
            Hide completed tasks
          </Option>
          {available && (
            <Option on={view.waiting} onClick={() => setView({ waiting: !view.waiting })}>
              Waiting on other tasks
            </Option>
          )}
          <Facet title="Due">
            {DUE_FILTERS.map((d) => (
              <Option
                key={d}
                on={view.due === d}
                onClick={() => setView({ due: view.due === d ? null : d })}
              >
                {DUE_LABEL[d]}
              </Option>
            ))}
          </Facet>
          <Facet title="Assignee">
            <Toggles
              value={view.assignees}
              onChange={(assignees) => setView({ assignees })}
              options={[
                { value: ME, node: "Me" },
                { value: NOBODY, node: "Unassigned" },
                ...members.map((m) => ({
                  value: m.id,
                  node: (
                    <>
                      <AssigneeAvatar profile={m} />
                      <span className="truncate">{displayName(m)}</span>
                    </>
                  ),
                })),
              ]}
            />
          </Facet>
          <Facet title="Status">
            <Toggles
              value={view.statuses}
              onChange={(next) => setView({ statuses: next })}
              options={statuses.map((s) => ({
                value: s.id,
                node: <Dot color={s.color} name={s.name} />,
              }))}
            />
          </Facet>
          <Facet title="Priority">
            <Toggles
              value={view.priorities}
              onChange={(priorities) => setView({ priorities })}
              options={PRIORITIES.map((p) => ({
                value: p.value,
                node: <PriorityFlag priority={p.value} showLabel />,
              }))}
            />
          </Facet>
          {labels.length > 0 && (
            <Facet title="Type">
              <Toggles
                value={view.labels}
                onChange={(next) => setView({ labels: next })}
                options={labels.map((l) => ({
                  value: l.id,
                  node: <Dot color={l.color} name={l.name} />,
                }))}
              />
            </Facet>
          )}
          {hasSprints && (
            <Facet title="Sprint">
              <Toggles
                value={view.sprints}
                onChange={(next) => setView({ sprints: next })}
                options={[
                  { value: CURRENT_SPRINT, node: "Current sprint" },
                  { value: NO_SPRINT, node: "No sprint" },
                  // Finished ones only while they're chosen.
                  ...sprints
                    .filter((s) => !s.completed_at || view.sprints.includes(s.id))
                    .map((s) => ({
                      value: s.id,
                      node: <span className="truncate">{s.name}</span>,
                    })),
                ]}
              />
            </Facet>
          )}
          {facets.map((f) => (
            <Facet key={f.id} title={f.name}>
              <Toggles
                value={view.fields[f.id] ?? []}
                onChange={(next) => setView({ fields: { ...view.fields, [f.id]: next } })}
                options={
                  f.type === "checkbox"
                    ? [
                        { value: "yes", node: "Yes" },
                        { value: "no", node: "No" },
                      ]
                    : f.options.map((o) => ({
                        value: o.id,
                        node: <Dot color={o.color} name={o.name} />,
                      }))
                }
              />
            </Facet>
          ))}
        </PopoverContent>
      </Popover>

      {grouping && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <Rows3 className="size-4" /> Group: {groupLabel}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>Group by</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={view.group}
              onValueChange={(g) => setView({ group: g as GroupBy })}
            >
              {GROUPS.filter((g) => g !== "sprint" || hasSprints).map((g) => (
                <DropdownMenuRadioItem key={g} value={g}>
                  {GROUP_LABEL[g]}
                </DropdownMenuRadioItem>
              ))}
              {facets.map((f) => (
                <DropdownMenuRadioItem key={f.id} value={`cf:${f.id}` satisfies FieldKey}>
                  {f.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {active && (
        <>
          <Button variant="ghost" size="sm" onClick={() => setView(clearFilters(view))}>
            <X className="size-3.5" /> Clear
          </Button>
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {shown} of {total} tasks
          </span>
        </>
      )}
      {children && <div className="ml-auto flex items-center gap-2">{children}</div>}
    </div>
  );
}

// Browsers limit how often the URL may change, so typing is debounced.
function SearchBox({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Changed from outside: Clear, a saved view, the back button.
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        placeholder="Search tasks…"
        aria-label="Search tasks"
        value={draft}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            setSeen(next);
            onChange(next);
          }, 200);
        }}
        className="h-8 w-48 pl-8"
      />
    </div>
  );
}

function Facet({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <p className="mb-1 px-2 text-xs font-medium text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

function Toggles<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T[];
  options: { value: T; node: React.ReactNode }[];
  onChange: (next: T[]) => void;
}) {
  return options.map((o) => {
    const on = value.includes(o.value);
    return (
      <Option
        key={o.value}
        on={on}
        onClick={() =>
          onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])
        }
      >
        {o.node}
      </Option>
    );
  });
}

function Option({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
    >
      <span className="flex min-w-0 grow items-center gap-2">{children}</span>
      <Check className={cn("size-4 shrink-0", !on && "opacity-0")} />
    </button>
  );
}

export function Dot({ color, name }: { color: string | null; name: string }) {
  return (
    <>
      <span
        className="size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: color ?? "#94a3b8" }}
      />
      <span className="truncate">{name}</span>
    </>
  );
}
