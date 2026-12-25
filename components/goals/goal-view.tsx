"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MoreHorizontal, Plus, Target, X } from "lucide-react";
import { toast } from "sonner";
import { Topbar } from "@/components/app/topbar";
import { GoalBadge, ProgressBar, useGoals } from "@/components/goals/goal-bits";
import { GoalDialog } from "@/components/goals/goal-dialog";
import { TargetDialog } from "@/components/goals/target-dialog";
import { count, shortDay } from "@/components/reports/format";
import { Card, Notice } from "@/components/reports/parts";
import { useSprints } from "@/components/sprints/use-sprints";
import { AssigneeAvatar } from "@/components/task/task-bits";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useToday } from "@/components/views/use-project-view";
import {
  addGoalNote,
  archiveGoal,
  deleteGoal,
  deleteGoalNote,
  deleteTarget,
  recordProgress,
} from "@/lib/actions/goals";
import { displayName, relativeTime } from "@/lib/format";
import {
  expectedProgress,
  goalProgress,
  goalState,
  percent,
  targetProgress,
  withUnit,
  type TaskCounts,
} from "@/lib/goals";
import { taskHref } from "@/lib/links";
import { fetchGoalUpdates, qk, type GoalsData } from "@/lib/queries";
import type { OrgDirectory } from "@/lib/org-directory";
import type { Goal, GoalTarget } from "@/lib/database.types";

export function GoalView({
  goalId,
  directory,
  currentUserId,
}: {
  goalId: string;
  directory: OrgDirectory;
  currentUserId: string;
}) {
  const { orgId, orgSlug } = directory;
  const { data, error } = useGoals(orgId);
  const goal = data?.goals.find((g) => g.id === goalId);

  return (
    <div className="flex h-full flex-col">
      <Topbar icon={<Target className="size-[19px] shrink-0 text-muted-foreground" />}>
        <Link href={`/${orgSlug}/goals`} className="text-sm text-muted-foreground hover:underline">
          Goals
        </Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="truncate text-[15.5px] font-bold tracking-tight">{goal?.name ?? "Goal"}</h1>
      </Topbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 md:px-6">
          {data === null ? (
            <Notice>
              Goals aren&apos;t set up yet. Someone with access to the database needs to apply
              migration 0028.
            </Notice>
          ) : data && goal ? (
            <GoalBody goal={goal} data={data} directory={directory} currentUserId={currentUserId} />
          ) : data ? (
            <Notice>
              This goal no longer exists.
              <Button asChild variant="outline" size="sm">
                <Link href={`/${orgSlug}/goals`}>All goals</Link>
              </Button>
            </Notice>
          ) : error ? (
            <Notice>Couldn&apos;t load the goal. Reload the page to try again.</Notice>
          ) : (
            <div className="flex justify-center py-24">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type Open = "edit" | "delete" | "new-target" | { edit: GoalTarget } | { remove: GoalTarget } | null;

function GoalBody({
  goal,
  data,
  directory,
  currentUserId,
}: {
  goal: Goal;
  data: GoalsData;
  directory: OrgDirectory;
  currentUserId: string;
}) {
  const { orgId, orgSlug } = directory;
  const router = useRouter();
  const today = useToday();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  // Also matches the goals' updates.
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["goals"] });

  const targets = data.targets.get(goal.id) ?? [];
  const progress = goalProgress(targets, data.counts);
  const state = goalState(goal, progress, today);
  const expected = expectedProgress(goal, today);
  const owner = directory.members.find((m) => m.id === goal.owner_id);

  async function archive() {
    const { error } = await archiveGoal(goal.id, !goal.archived_at);
    if (error) return void toast.error(error);
    toast.success(goal.archived_at ? "Goal restored" : "Goal archived");
    refresh();
  }

  return (
    <>
      <section aria-label="Progress" className="rounded-xl border bg-card p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
              <GoalBadge state={state} />
              {goal.archived_at && <span className="text-muted-foreground">Archived</span>}
              <span>
                {goal.due_date
                  ? `${shortDay(goal.start_date)} – ${shortDay(goal.due_date)}`
                  : `Since ${shortDay(goal.start_date)}`}
              </span>
              {owner && (
                <span className="flex min-w-0 items-center gap-1.5">
                  <AssigneeAvatar profile={owner} />
                  <span className="truncate">{displayName(owner)}</span>
                </span>
              )}
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" className="-mt-1 size-8" aria-label="Goal options">
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setOpen("edit")}>Edit</DropdownMenuItem>
              <DropdownMenuItem onSelect={archive}>
                {goal.archived_at ? "Restore" : "Archive"}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setOpen("delete")}>
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="mt-4 flex items-center gap-4">
          <ProgressBar
            className="flex-1"
            label="Goal progress"
            progress={progress ?? 0}
            expected={expected}
          />
          <span className="text-2xl font-semibold tracking-tight tabular-nums">
            {progress === null ? "–" : `${percent(progress)}%`}
          </span>
        </div>
        {progress !== null && (state === "behind" || state === "on_track") && expected !== null && (
          <p className="mt-1 text-xs text-muted-foreground">
            A steady pace would be at {percent(expected)}% today.
          </p>
        )}
        {goal.description && (
          <p className="mt-3 text-sm break-words whitespace-pre-wrap">{goal.description}</p>
        )}
      </section>

      <Card
        title="Targets"
        subtitle="Each counts equally towards the goal"
        action={
          <Button size="sm" variant="outline" onClick={() => setOpen("new-target")}>
            <Plus className="size-4" />
            Add target
          </Button>
        }
      >
        {targets.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Add at least one target to follow this goal&apos;s progress.
          </p>
        ) : (
          <ul className="divide-y">
            {targets.map((t) => (
              <TargetRow
                key={t.id}
                target={t}
                counts={data.counts.get(t.id)}
                directory={directory}
                onChanged={refresh}
                onEdit={() => setOpen({ edit: t })}
                onRemove={() => setOpen({ remove: t })}
              />
            ))}
          </ul>
        )}
      </Card>

      <Updates
        goal={goal}
        targets={targets}
        directory={directory}
        currentUserId={currentUserId}
        onChanged={refresh}
      />

      {open === "edit" && (
        <GoalDialog
          directory={directory}
          goal={goal}
          currentUserId={currentUserId}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {(open === "new-target" || (typeof open === "object" && open && "edit" in open)) && (
        <TargetDialog
          directory={directory}
          goalId={goal.id}
          target={typeof open === "object" ? open.edit : null}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {open === "delete" && (
        <ConfirmDelete
          title={`Delete ${goal.name}?`}
          text="Its targets and updates go too. This can't be undone. To put it away instead, archive it."
          action="Delete goal"
          run={() => deleteGoal(goal.id)}
          onClose={close}
          onDone={() => {
            router.push(`/${orgSlug}/goals`);
            void queryClient.invalidateQueries({ queryKey: qk.goals(orgId) });
          }}
        />
      )}
      {typeof open === "object" && open && "remove" in open && (
        <ConfirmDelete
          title={`Delete ${open.remove.name}?`}
          text="Its history goes too, and the goal's progress changes."
          action="Delete target"
          run={() => deleteTarget(open.remove.id)}
          onClose={close}
          onDone={refresh}
        />
      )}
    </>
  );
}

function TargetRow({
  target: t,
  counts,
  directory,
  onChanged,
  onEdit,
  onRemove,
}: {
  target: GoalTarget;
  counts: TaskCounts | undefined;
  directory: OrgDirectory;
  onChanged: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const progress = targetProgress(t, counts);

  async function toggle(done: boolean) {
    setBusy(true);
    const { error } = await recordProgress(t.id, done ? 1 : 0, "");
    setBusy(false);
    if (error) return void toast.error(error);
    onChanged();
  }

  return (
    <li className="flex items-center gap-3 py-3">
      {t.kind === "check" && (
        <Checkbox
          checked={t.current_value === 1}
          disabled={busy}
          aria-label={`${t.name} done`}
          onCheckedChange={(on) => toggle(on === true)}
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm break-words">{t.name}</p>
        {t.kind === "check" ? (
          <p className="text-xs text-muted-foreground">{t.current_value === 1 ? "Done" : "Not done"}</p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {t.kind === "number" ? (
                <>
                  {withUnit(t.current_value, t.unit)} of {withUnit(t.target_value, t.unit)}
                  {t.start_value !== 0 && `, from ${withUnit(t.start_value, t.unit)}`}
                </>
              ) : (
                <TaskSource target={t} counts={counts} directory={directory} />
              )}
            </p>
            <ProgressBar className="mt-2" label={t.name} progress={progress} />
          </>
        )}
      </div>
      {t.kind !== "check" && (
        <span className="w-10 text-right text-sm tabular-nums">{percent(progress)}%</span>
      )}
      {t.kind === "number" && <RecordProgress target={t} onSaved={onChanged} />}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            className="size-7 shrink-0 text-muted-foreground"
            aria-label={`Options for ${t.name}`}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={onRemove}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

function TaskSource({
  target: t,
  counts,
  directory,
}: {
  target: GoalTarget;
  counts: TaskCounts | undefined;
  directory: OrgDirectory;
}) {
  const { sprints, available } = useSprints(directory.orgId);
  if (!t.project_id && !t.sprint_id)
    return <>Its project or sprint was deleted. Delete this target, or add another.</>;
  const done = `${count(counts?.done ?? 0)} of ${count(counts?.total ?? 0)} tasks done`;
  const link = "underline-offset-2 hover:underline";
  if (t.sprint_id) {
    const sprint = sprints.find((s) => s.id === t.sprint_id);
    return (
      <>
        {done}
        {available && sprint && (
          <>
            {" in "}
            <Link className={link} href={`/${directory.orgSlug}/sprints/${sprint.id}`}>
              {sprint.name}
            </Link>
          </>
        )}
      </>
    );
  }
  const project = directory.projects.find((p) => p.id === t.project_id);
  return (
    <>
      {done}
      {" in "}
      {project ? (
        <Link className={link} href={taskHref(directory.orgSlug, project.id)}>
          {project.name}
        </Link>
      ) : (
        "a private project"
      )}
    </>
  );
}

function RecordProgress({ target, onSaved }: { target: GoalTarget; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" aria-label={`Update ${target.name}`}>
          Update
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <ProgressForm
          target={target}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function ProgressForm({ target, onSaved }: { target: GoalTarget; onSaved: () => void }) {
  const [value, setValue] = useState(String(target.current_value));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await recordProgress(target.id, Number(value), note);
    setBusy(false);
    if (error) return void toast.error(error);
    onSaved();
  }

  return (
    <form onSubmit={save} className="grid gap-3">
      <label className="grid gap-1.5 text-sm font-medium">
        {target.unit ? `Now (${target.unit})` : "Now"}
        <Input
          type="number"
          step="any"
          required
          autoFocus
          value={value}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Note (optional)
        <Textarea value={note} maxLength={2000} rows={2} onChange={(e) => setNote(e.target.value)} />
      </label>
      <Button type="submit" size="sm" disabled={busy}>
        Save
      </Button>
    </form>
  );
}

function Updates({
  goal,
  targets,
  directory,
  currentUserId,
  onChanged,
}: {
  goal: Goal;
  targets: GoalTarget[];
  directory: OrgDirectory;
  currentUserId: string;
  onChanged: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: updates = [] } = useQuery({
    queryKey: qk.goalUpdates(goal.id),
    queryFn: () => fetchGoalUpdates(goal.id),
    staleTime: 0,
  });
  const people = new Map(directory.members.map((m) => [m.id, m]));
  const byId = new Map(targets.map((t) => [t.id, t]));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await addGoalNote(directory.orgId, goal.id, note);
    setBusy(false);
    if (error) return void toast.error(error);
    setNote("");
    onChanged();
  }

  async function remove(id: string) {
    const { error } = await deleteGoalNote(id);
    if (error) return void toast.error(error);
    onChanged();
  }

  return (
    <Card title="Updates" subtitle="Changes to its targets, and notes on how it's going">
      <form onSubmit={add} className="flex items-end gap-2">
        <Textarea
          value={note}
          maxLength={2000}
          rows={1}
          aria-label="Write an update"
          placeholder="How is it going?"
          onChange={(e) => setNote(e.target.value)}
        />
        <Button type="submit" disabled={busy || !note.trim()}>
          Post
        </Button>
      </form>
      <ul className="mt-4 space-y-4">
        {updates.map((u) => {
          const person = people.get(u.user_id ?? "");
          const target = byId.get(u.target_id ?? "");
          return (
            <li key={u.id} className="flex gap-2.5 text-sm">
              <span className="mt-0.5 w-5 shrink-0">
                <AssigneeAvatar profile={person} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words">
                  <span className="font-medium">
                    {person ? displayName(person) : "Former member"}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    {target && u.new_value !== null && `${describe(target, u.old_value, u.new_value)} · `}
                    {relativeTime(u.created_at)}
                  </span>
                </p>
                {u.note && <p className="break-words whitespace-pre-wrap">{u.note}</p>}
              </div>
              {u.new_value === null && u.user_id === currentUserId && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-6 shrink-0 text-muted-foreground"
                  aria-label="Delete this note"
                  onClick={() => remove(u.id)}
                >
                  <X className="size-3.5" />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function describe(t: GoalTarget, from: number | null, to: number): string {
  if (t.kind === "check") return to === 1 ? `finished ${t.name}` : `reopened ${t.name}`;
  if (from === to) return `wrote about ${t.name}`;
  return `changed ${t.name} from ${withUnit(from ?? 0, t.unit)} to ${withUnit(to, t.unit)}`;
}

function ConfirmDelete({
  title,
  text,
  action,
  run,
  onClose,
  onDone,
}: {
  title: string;
  text: string;
  action: string;
  run: () => Promise<{ error: string | null }>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={async (e) => {
              e.preventDefault();
              setBusy(true);
              const { error } = await run();
              setBusy(false);
              if (error) return void toast.error(error);
              onClose();
              onDone();
            }}
          >
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
