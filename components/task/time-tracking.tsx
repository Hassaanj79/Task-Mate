"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Hourglass, Timer, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PropertyRow, plainControl } from "@/components/task/property-row";
import { TimerButton } from "@/components/task/timer";
import { useProject } from "@/components/project/project-context";
import { deleteTimeEntry, logTime } from "@/lib/actions/power";
import { todayKey } from "@/lib/dates";
import { formatDuration, parseDuration } from "@/lib/duration";
import { displayName } from "@/lib/format";
import { fetchTime, qk } from "@/lib/queries";
import { canConfigureOrg } from "@/lib/rbac";
import { cn } from "@/lib/utils";

/** The "Time" and "Estimate" rows of the task panel. */
export function TimeTracking({
  taskId,
  estimate,
  canWrite,
  onEstimate,
}: {
  taskId: string;
  estimate: number | null;
  canWrite: boolean;
  onEstimate: (minutes: number | null) => void;
}) {
  const { orgId, projectId, members, role, currentUserId } = useProject();
  const queryClient = useQueryClient();
  const { data: entries } = useQuery({
    queryKey: qk.time(taskId),
    queryFn: () => fetchTime(taskId),
  });
  if (!entries) return null;

  const finished = entries.flatMap((e) =>
    e.ended_at
      ? [{ ...e, seconds: (Date.parse(e.ended_at) - Date.parse(e.started_at)) / 1000 }]
      : [],
  );
  const total = finished.reduce((n, e) => n + e.seconds, 0);
  const over = estimate !== null && total > estimate * 60;
  const nameOf = (id: string) => {
    const m = members.find((x) => x.id === id);
    return m ? displayName(m) : "Former member";
  };

  async function settle(res: { error: string | null }) {
    if (res.error) toast.error(res.error);
    queryClient.invalidateQueries({ queryKey: qk.time(taskId) });
    queryClient.invalidateQueries({ queryKey: qk.extras(projectId) });
    queryClient.invalidateQueries({ queryKey: qk.activity(taskId) });
    return !res.error;
  }

  return (
    <>
      <PropertyRow icon={Timer} label="Track time">
      <div className="flex items-center gap-1 pl-2">
        {canWrite && <TimerButton taskId={taskId} />}
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn("truncate rounded px-1.5 py-1 hover:bg-muted", over && "text-destructive")}
              title={over ? "Over the estimate" : "Tracked time"}
            >
              {formatDuration(total)} tracked
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80">
            {canWrite && (
              <LogTime onLog={async (input) => settle(await logTime(taskId, orgId, input))} />
            )}
            <div className="max-h-56 overflow-y-auto">
              {finished.length === 0 && (
                <p className="text-xs text-muted-foreground">No time tracked yet.</p>
              )}
              {finished.map((e) => (
                <div key={e.id} className="group flex items-center gap-2 py-1">
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{nameOf(e.user_id)}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {format(new Date(e.started_at), "MMM d, h:mm a")}
                      {e.note && ` · ${e.note}`}
                    </p>
                  </div>
                  <span className="tabular-nums">{formatDuration(e.seconds)}</span>
                  {(e.user_id === currentUserId || canConfigureOrg(role)) && (
                    <button
                      type="button"
                      aria-label={`Delete ${formatDuration(e.seconds)} by ${nameOf(e.user_id)}`}
                      onClick={async () => settle(await deleteTimeEntry(e.id))}
                      className="rounded p-1 text-muted-foreground opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      </div>
      </PropertyRow>

      <PropertyRow icon={Hourglass} label="Estimate">
      <Input
        key={estimate}
        aria-label="Time estimate"
        defaultValue={estimate ? formatDuration(estimate * 60) : ""}
        disabled={!canWrite}
        placeholder="e.g. 2h 30m"
        onBlur={(e) => {
          const text = e.target.value.trim();
          const minutes = text ? parseDuration(text) : null;
          if (text && minutes === null) {
            toast.error("Write a time like 45m, 2h or 1h 30m.");
            e.target.value = estimate ? formatDuration(estimate * 60) : "";
          } else if (minutes !== estimate) onEstimate(minutes);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className={plainControl}
      />
      </PropertyRow>
    </>
  );
}

function LogTime({
  onLog,
}: {
  onLog: (input: { minutes: number; startedAt: string; note: string }) => Promise<boolean>;
}) {
  const [time, setTime] = useState("");
  const [day, setDay] = useState(() => todayKey());
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const minutes = parseDuration(time);
    if (!minutes) {
      toast.error("Write a time like 45m, 2h or 1h 30m.");
      return;
    }
    // Today: it ended just now. Another day: it started at 9 in the morning.
    const start =
      day === todayKey()
        ? new Date(Date.now() - minutes * 60_000)
        : new Date(`${day}T09:00:00`);
    if (Number.isNaN(start.getTime())) {
      toast.error("Pick a day.");
      return;
    }
    setPending(true);
    if (await onLog({ minutes, startedAt: start.toISOString(), note })) {
      setTime("");
      setNote("");
    }
    setPending(false);
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-1.5 border-b pb-2.5">
      <Input
        value={time}
        onChange={(e) => setTime(e.target.value)}
        placeholder="1h 30m"
        aria-label="Time spent"
        className="h-8"
      />
      <Input
        type="date"
        value={day}
        max={todayKey()}
        onChange={(e) => setDay(e.target.value)}
        aria-label="Day"
        className="h-8"
      />
      <Input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Note (optional)"
        aria-label="Note"
        maxLength={500}
        className="h-8"
      />
      <Button type="submit" size="sm" className="h-8" disabled={pending}>
        Add time
      </Button>
    </form>
  );
}
