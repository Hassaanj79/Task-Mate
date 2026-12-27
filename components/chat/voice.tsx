"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, Loader2, Mic, Pause, Play, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ICON_BUTTON } from "@/components/chat/parts";
import { chatFileUrl } from "@/lib/chat/api";
import type { ChatFile } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const LONGEST = 10 * 60;
const BARS = 48;
/** The first one plays everywhere; not every browser can record it. */
const KINDS = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

export type Recorded = { file: File; seconds: number; peaks: number[] };

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const canRecord = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/** The loudness along the way, in as many bars as are shown. */
function squeeze(levels: number[], bars = BARS): number[] {
  if (levels.length === 0) return [];
  const loudest = Math.max(...levels, 0.05);
  return Array.from({ length: Math.min(bars, levels.length) }, (_, i, all = Math.min(bars, levels.length)) => {
    const part = levels.slice(Math.floor((i * levels.length) / all), Math.max(Math.floor(((i + 1) * levels.length) / all), Math.floor((i * levels.length) / all) + 1));
    return Math.round((Math.max(...part) / loudest) * 100);
  });
}

/** Records from the moment it's shown; replaces the text box until it's sent or thrown away. */
export function Recorder({ onSend, onClose }: { onSend: (r: Recorded) => Promise<void>; onClose: () => void }) {
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [state, setState] = useState<"asking" | "recording" | "stopped" | "sending">("asking");
  const [made, setMade] = useState<(Recorded & { url: string }) | null>(null);
  const stop = useRef<(send: boolean) => void>(() => {});
  const latest = useRef({ onSend, onClose });
  useEffect(() => {
    latest.current = { onSend, onClose };
  });

  async function send(r: Recorded) {
    setState("sending");
    try {
      await latest.current.onSend(r);
      latest.current.onClose();
    } catch {
      toast.error("The voice message couldn't be sent. Try again.");
      setState("stopped");
    }
  }
  const sending = useRef(send);

  useEffect(() => {
    let gone = false;
    let end = () => {};
    let url = "";
    void (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch (e) {
        if (gone) return;
        toast.error(
          (e as Error).name === "NotAllowedError"
            ? "The microphone is blocked. Allow it in the browser's settings for this site."
            : "No microphone was found.",
        );
        return latest.current.onClose();
      }
      const release = () => stream.getTracks().forEach((t) => t.stop());
      end = release;
      if (gone) return release();

      const kind = KINDS.find((k) => MediaRecorder.isTypeSupported(k));
      const recorder = new MediaRecorder(stream, { ...(kind && { mimeType: kind }), audioBitsPerSecond: 48_000 });
      const context = new AudioContext();
      const ear = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(ear);
      const wave = new Float32Array(ear.fftSize);
      const parts: Blob[] = [];
      const heard: number[] = [];
      const started = performance.now();
      let sendIt = false;
      const timer = setInterval(() => {
        ear.getFloatTimeDomainData(wave);
        heard.push(Math.sqrt(wave.reduce((n, x) => n + x * x, 0) / wave.length));
        setLevels(heard.slice(-BARS));
        const lasted = (performance.now() - started) / 1000;
        setSeconds(lasted);
        if (lasted >= LONGEST) stop.current(false);
      }, 100);
      const close = () => {
        clearInterval(timer);
        release();
        if (context.state !== "closed") void context.close();
      };
      recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
      recorder.onstop = () => {
        const lasted = (performance.now() - started) / 1000;
        close();
        if (gone) return;
        const type = (recorder.mimeType || "audio/webm").split(";")[0];
        const file = new File(parts, `Voice message.${type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"}`, { type });
        url = URL.createObjectURL(file);
        const r = { file, seconds: Math.round(lasted * 10) / 10, peaks: squeeze(heard), url };
        setMade(r);
        if (sendIt) void sending.current(r);
        else setState("stopped");
      };
      stop.current = (now) => {
        sendIt = now;
        if (recorder.state !== "inactive") recorder.stop();
      };
      end = () => {
        if (recorder.state !== "inactive") recorder.stop();
        else close();
      };
      recorder.start();
      setState("recording");
    })().catch(() => {
      if (gone) return;
      toast.error("This browser couldn't record. Try another one.");
      latest.current.onClose();
    });
    return () => {
      gone = true;
      end();
      if (url) URL.revokeObjectURL(url);
    };
  }, []);

  return (
    <div role="group" aria-label="Voice message" className="flex h-11 items-center gap-2" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <button type="button" autoFocus aria-label="Throw away" title="Throw away" onClick={onClose} disabled={state === "sending"} className={cn(ICON_BUTTON, "size-9")}>
        <Trash2 className="size-4" />
      </button>
      {made ? (
        <Player src={made.url} seconds={made.seconds} peaks={made.peaks} className="min-w-0 flex-1" />
      ) : (
        <>
          <span className={cn("size-2.5 shrink-0 rounded-full bg-brand", state === "recording" && "animate-pulse motion-reduce:animate-none")} />
          <span role="timer" className="w-10 shrink-0 text-sm font-medium tabular-nums">{clock(seconds)}</span>
          <span aria-hidden className="flex h-8 min-w-0 flex-1 items-center justify-end gap-[2px] overflow-hidden">
            {levels.map((l, i) => (
              <span key={i} className="w-[3px] shrink-0 rounded-full bg-brand" style={{ height: `${Math.min(100, 10 + l * 400)}%` }} />
            ))}
          </span>
          <button type="button" aria-label="Stop and listen" title="Stop and listen" onClick={() => stop.current(false)} disabled={state !== "recording"} className={cn(ICON_BUTTON, "size-9")}>
            <Square className="size-3.5 fill-current" />
          </button>
        </>
      )}
      <button
        type="button"
        aria-label="Send the voice message"
        title="Send"
        disabled={state === "asking" || state === "sending"}
        onClick={() => (made ? void send(made) : stop.current(true))}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-solid text-white transition hover:bg-primary-solid-hover disabled:bg-secondary disabled:text-muted-foreground"
      >
        {state === "sending" ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-[18px]" />}
      </button>
    </div>
  );
}

export const VoiceButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" aria-label="Record a voice message" title="Record a voice message" onClick={onClick} className={ICON_BUTTON}>
    <Mic className="size-4" />
  </button>
);

// Starting one stops the other.
let playing: HTMLAudioElement | null = null;
const SPEEDS = [1, 1.5, 2];

function Player({
  src,
  seconds,
  peaks,
  className,
  onFail,
}: {
  src: string | null;
  seconds: number;
  peaks: number[];
  className?: string;
  onFail?: () => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [speed, setSpeed] = useState(1);
  const bars = peaks.length ? peaks : Array<number>(BARS).fill(30);

  function toggle() {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) return el.pause();
    if (playing !== el) playing?.pause();
    playing = el;
    el.playbackRate = speed;
    // A new address, or a kind of sound this browser can't play.
    el.play().catch((e: Error) => e.name !== "AbortError" && (onFail?.(), toast.error("This browser can't play that voice message.")));
  }
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <audio
        ref={audio}
        src={src ?? undefined}
        preload="none"
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onEnded={() => setAt(0)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
      />
      <button
        type="button"
        aria-label={on ? "Pause" : "Play"}
        disabled={!src}
        onClick={toggle}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-solid text-white transition hover:bg-primary-solid-hover disabled:opacity-60"
      >
        {on ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
      </button>
      <span className="relative flex h-8 min-w-0 flex-1 items-center gap-[2px] rounded has-focus-visible:ring-2 has-focus-visible:ring-ring/50">
        {bars.map((p, i) => (
          <span
            key={i}
            aria-hidden
            className={cn("min-w-px flex-1 rounded-full transition-colors", (i + 0.5) / bars.length <= at / seconds ? "bg-brand" : "bg-foreground/25")}
            style={{ height: `${12 + p * 0.88}%` }}
          />
        ))}
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={`${clock(at)} of ${clock(seconds)}`}
          min={0}
          max={seconds}
          step={0.1}
          value={Math.min(at, seconds)}
          onChange={(e) => {
            const to = Number(e.target.value);
            setAt(to);
            if (audio.current) audio.current.currentTime = to;
          }}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
        />
      </span>
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-secondary-foreground">{clock(on || at ? at : seconds)}</span>
      <button
        type="button"
        aria-label={`Speed ${speed}`}
        title="Speed"
        onClick={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
          setSpeed(next);
          if (audio.current) audio.current.playbackRate = next;
        }}
        className="w-9 shrink-0 rounded-full border bg-card py-0.5 text-[11px] font-semibold tabular-nums hover:border-border-strong"
      >
        {speed}×
      </button>
    </div>
  );
}

/** The address of a file; it works for an hour. */
export const useFileUrl = (path: string) =>
  useQuery({
    queryKey: ["chat", "file", path],
    queryFn: () => chatFileUrl(path),
    staleTime: 50 * 60_000,
    refetchInterval: 50 * 60_000,
  });

export function VoiceMessage({ file }: { file: ChatFile }) {
  const { data: src, refetch } = useFileUrl(file.path);
  return (
    <div role="group" aria-label={`Voice message, ${clock(file.seconds ?? 0)}`} className="w-80 max-w-full py-0.5">
      <Player src={src ?? null} seconds={file.seconds || 1} peaks={file.peaks ?? []} onFail={() => void refetch()} />
    </div>
  );
}
