"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useShell } from "@/components/app/shell-context";
import { startTimer, stopTimer } from "@/lib/actions/power";
import { formatClock } from "@/lib/duration";
import { taskHref } from "@/lib/links";
import { fetchTimer, qk } from "@/lib/queries";

export function useTimer() {
  const { currentUserId } = useShell();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const { data: running = null } = useQuery({
    queryKey: qk.timer,
    queryFn: () => fetchTimer(currentUserId),
    // It may be started or stopped on another device.
    refetchInterval: 60_000,
  });

  async function run(action: () => Promise<{ error: string | null }>) {
    setPending(true);
    try {
      const res = await action();
      if (res.error) toast.error(res.error);
    } catch {
      toast.error("Couldn't reach the server. Check your connection.");
    }
    setPending(false);
    queryClient.invalidateQueries({ queryKey: qk.timer });
    queryClient.invalidateQueries({ queryKey: ["task"] });
    queryClient.invalidateQueries({ queryKey: ["tasks"] });
  }

  return {
    running,
    pending,
    start: (taskId: string) => run(() => startTimer(taskId)),
    stop: () => run(stopTimer),
  };
}

/** Counts up from a time. */
export function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="tabular-nums">{formatClock((now - Date.parse(since)) / 1000)}</span>
  );
}

export function TimerButton({ taskId }: { taskId: string }) {
  const { running, pending, start, stop } = useTimer();
  const here = running?.task_id === taskId ? running : null;
  return (
    <Button
      variant={here ? "default" : "outline"}
      size="sm"
      className="h-7 gap-1.5"
      disabled={pending}
      onClick={() => (here ? stop() : start(taskId))}
    >
      {here ? (
        <>
          <Square className="size-3 fill-current" /> Stop <Elapsed since={here.started_at} />
        </>
      ) : (
        <>
          <Play className="size-3 fill-current" /> Start timer
        </>
      )}
    </Button>
  );
}

/** Shown on every page while the person's timer runs. */
export function RunningTimerBar() {
  const { running, pending, stop } = useTimer();
  if (!running) return null;
  const { task } = running;
  return (
    <div
      role="status"
      aria-label="Running timer"
      className="absolute bottom-4 left-4 z-40 flex max-w-[min(20rem,calc(100vw-2rem))] items-center gap-2 rounded-full border bg-card py-1.5 pl-3 pr-1.5 text-sm shadow-lg"
    >
      <span className="size-2 shrink-0 animate-pulse rounded-full bg-primary" />
      {task?.org ? (
        <Link
          href={taskHref(task.org.slug, task.project_id, running.task_id)}
          className="min-w-0 truncate hover:underline"
        >
          {task.title}
        </Link>
      ) : (
        <span className="text-muted-foreground">Timer</span>
      )}
      <Elapsed since={running.started_at} />
      <Button
        size="icon"
        className="size-7 shrink-0 rounded-full"
        disabled={pending}
        onClick={stop}
        aria-label="Stop timer"
        title="Stop timer"
      >
        <Square className="size-3 fill-current" />
      </Button>
    </div>
  );
}
