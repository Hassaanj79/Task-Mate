"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { axisTicks } from "@/lib/reports";
import { cn } from "@/lib/utils";

export type Series = {
  name: string;
  color: string;
  /** null: no value there (yet). Only at the end of a line. */
  values: (number | null)[];
  /** A target to compare with, not data. */
  reference?: boolean;
};

const HEIGHT = 200;
const TOP = 10;
const BOTTOM = 24;
const LEFT = 36;
const RIGHT = 10;

/**
 * Lines, or columns for a single series, over time. Point at it, or focus it
 * and use the arrow keys, to read the values.
 */
export function Plot({
  kind,
  label,
  series,
  axisLabels,
  titles,
  format = String,
  formatAxis = format,
  minStep = 1,
  onPick,
}: {
  kind: "line" | "bar";
  label: string;
  series: Series[];
  /** Short name of each position, under the axis. */
  axisLabels: string[];
  /** Full name of each position, in the tooltip. */
  titles: string[];
  format?: (value: number) => string;
  formatAxis?: (value: number) => string;
  minStep?: number;
  /** Clicking a position, or Enter on it. */
  onPick?: (index: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const hint = useId();

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const count = titles.length;
  const ticks = axisTicks(Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0))), minStep);
  const max = ticks[ticks.length - 1];
  const plotWidth = Math.max(0, width - LEFT - RIGHT);
  const band = plotWidth / count;
  const x = (i: number) => LEFT + band * (i + 0.5);
  const y = (v: number) => TOP + (HEIGHT - TOP - BOTTOM) * (1 - v / max);
  const base = y(0);
  const every = Math.max(1, Math.ceil(52 / Math.max(band, 1)));
  // The shown data can shrink while something is pointed at.
  const at = active !== null && active < count ? active : null;

  const shown = at === null ? [] : series.filter((s) => s.values[at] !== null);

  function onKeyDown(e: React.KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) {
      e.preventDefault();
      setActive(Math.min(count - 1, Math.max(0, (at ?? (step > 0 ? -1 : count)) + step)));
    } else if (e.key === "Escape") setActive(null);
    else if (e.key === "Enter" && at !== null) onPick?.(at);
  }

  return (
    <div
      ref={box}
      className={cn("relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50", onPick && at !== null && "cursor-pointer")}
      onClick={() => at !== null && onPick?.(at)}
      role="group"
      tabIndex={0}
      aria-label={label}
      aria-describedby={hint}
      onKeyDown={onKeyDown}
      onBlur={() => setActive(null)}
      onPointerMove={(e) => {
        const left = e.currentTarget.getBoundingClientRect().left;
        const i = Math.floor((e.clientX - left - LEFT) / band);
        setActive(i >= 0 && i < count ? i : null);
      }}
      onPointerLeave={() => setActive(null)}
    >
      <span id={hint} className="sr-only">
        Use the left and right arrow keys to read values{onPick && ", and Enter to see the records"}.
      </span>
      <svg width="100%" height={HEIGHT} className="block" aria-hidden>
        {width > 0 && (
          <>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} className="stroke-border" />
                <text
                  x={LEFT - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {formatAxis(t)}
                </text>
              </g>
            ))}
            {axisLabels.map((text, i) =>
              i % every === 0 ? (
                <text
                  key={i}
                  x={x(i)}
                  y={HEIGHT - 6}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[11px]"
                >
                  {text}
                </text>
              ) : null,
            )}
            {kind === "bar"
              ? series[0].values.map((v, i) => {
                  if (!v || v <= 0) return null;
                  const w = Math.min(24, Math.max(2, band - 2));
                  const h = Math.max(1, base - y(v));
                  const r = Math.min(4, w / 2, h);
                  return (
                    <path
                      key={i}
                      d={`M${x(i) - w / 2},${base} v${r - h} q0,${-r} ${r},${-r} h${w - 2 * r} q${r},0 ${r},${r} v${h - r} z`}
                      fill={series[0].color}
                      opacity={at === null || at === i ? 1 : 0.45}
                    />
                  );
                })
              : series.map((s) => (
                  <polyline
                    key={s.name}
                    points={s.values
                      .flatMap((v, i) => (v === null ? [] : [`${x(i)},${y(v)}`]))
                      .join(" ")}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={s.reference ? 1.5 : 2}
                    strokeDasharray={s.reference ? "6 4" : undefined}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ))}
            {kind === "line" && at !== null && (
              <>
                <line x1={x(at)} x2={x(at)} y1={TOP} y2={base} className="stroke-muted-foreground/60" />
                {shown.map((s) => (
                  <circle
                    key={s.name}
                    cx={x(at)}
                    cy={y(s.values[at] ?? 0)}
                    r={5}
                    fill={s.color}
                    className="stroke-card"
                    strokeWidth={2}
                  />
                ))}
              </>
            )}
          </>
        )}
      </svg>
      <div aria-live="polite">
        {at !== null && (
          <div
            className={cn(
              "pointer-events-none absolute top-1 z-10 rounded-md border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap text-popover-foreground shadow-md",
              x(at) > width / 2 ? "-translate-x-[calc(100%+10px)]" : "translate-x-2.5",
            )}
            style={{ left: x(at) }}
          >
            <p className="mb-0.5 text-muted-foreground">{titles[at]}</p>
            {shown.map((s) => (
              <p key={s.name} className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="font-semibold">{format(s.values[at] ?? 0)}</span>
                <span className="text-muted-foreground">{s.name}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
