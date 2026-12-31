import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import uPlot from "uplot";
import { buffers, useChannels, useLive } from "../stores/live";
import { usePrefs } from "../stores/prefs";
import { applyFilter, decimate, FilterError, findTrigger, type DisplayFilter } from "../utils/signal";
import { cn } from "../components/ui";
import { channelColor, cssVar, resolveColor } from "./colors";
import { Link } from "react-router-dom";
import { acquireFor } from "../app/acquire";

/** Shown instead of a waveform when no sensor sends this channel: how to acquire it, never a stand-in. */
export function NoSensor({ channel, compact }: { channel: string; compact?: boolean }) {
  const a = acquireFor(channel);
  return (
    <div className="max-w-md space-y-1">
      <p className="font-medium text-ink">No {channel} sensor connected</p>
      {a && !compact && <p className="text-xs">{a.board ? <>Acquire it with <span className="font-medium">{a.board}</span>.</> : a.how}</p>}
      {a?.board && <Link to={a.lab} className="text-xs font-medium text-accent hover:underline">How to connect →</Link>}
    </div>
  );
}

export interface WaveformHandle {
  /** The samples currently on screen (after filtering), oldest first. */
  window(): { y: Float32Array; fs: number; unit: string } | null;
  canvas(): HTMLCanvasElement | null;
}

interface Props {
  channel: string;
  seconds?: number;
  height?: number;
  color?: string;
  filter?: DisplayFilter;
  compareRaw?: boolean;
  trigger?: number | null;
  yRange?: [number, number] | null;
  cursors?: [number, number] | null;
  className?: string;
}

export const Waveform = forwardRef<WaveformHandle, Props>(function Waveform(
  { channel, seconds = 6, height = 150, color, filter, compareRaw, trigger = null, yRange = null, cursors = null, className },
  ref,
) {
  useChannels([channel]);
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const shown = useRef<{ y: Float32Array; fs: number; unit: string } | null>(null);
  const [state, setState] = useState<"waiting" | "ok" | "error">("waiting");
  const [error, setError] = useState("");
  const [source, setSource] = useState<"simulation" | "hardware" | null>(null);
  const performance = usePrefs((s) => s.performance);
  const theme = usePrefs((s) => s.theme);
  const paused = useLive((s) => s.paused);
  const mode = useLive((s) => s.mode);
  const opts = useRef({ filter, compareRaw, trigger, yRange, cursors, seconds });
  opts.current = { filter, compareRaw, trigger, yRange, cursors, seconds };

  useImperativeHandle(ref, () => ({
    window: () => shown.current,
    canvas: () => host.current?.querySelector("canvas") ?? null,
  }));

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const stroke = resolveColor(color ?? channelColor(channel) ?? "var(--accent)");
    const axis = { stroke: cssVar("--mute"), grid: { stroke: cssVar("--line"), width: 1 }, ticks: { show: false }, font: "11px Inter Variable" };
    const u = new uPlot(
      {
        width: el.clientWidth || 300,
        height,
        legend: { show: false },
        cursor: { show: false },
        scales: { x: { time: false }, y: { range: (_u, min, max) => opts.current.yRange ?? (min === max ? [min - 1, max + 1] : [min - (max - min) * 0.08, max + (max - min) * 0.08]) } },
        axes: [{ ...axis, size: 26 }, { ...axis, size: 46 }],
        series: [{}, { stroke, width: 1.4, points: { show: false } }, { stroke: cssVar("--mute"), width: 1, points: { show: false }, alpha: 0.6 } as uPlot.Series],
        hooks: {
          draw: [
            (p) => {
              const ctx = p.ctx;
              const o = opts.current;
              const lines: [number, string][] = [];
              if (o.trigger !== null && shown.current) lines.push([0, cssVar("--warn")]);
              o.cursors?.forEach((c) => lines.push([c, cssVar("--emerald")]));
              for (const [x, col] of lines) {
                const px = p.valToPos(x, "x", true);
                ctx.save();
                ctx.strokeStyle = col;
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.moveTo(px, p.bbox.top);
                ctx.lineTo(px, p.bbox.top + p.bbox.height);
                ctx.stroke();
                ctx.restore();
              }
            },
          ],
        },
      },
      [[], [], []],
      el,
    );
    plot.current = u;
    const resize = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height }));
    resize.observe(el);

    let frame = 0;
    let last = 0;
    let lastTotal = -1;
    let lastState = "";
    let lastSource = "";
    const interval = performance ? 1000 / 15 : 1000 / 30;
    const render = (now: number) => {
      frame = requestAnimationFrame(render);
      if (now - last < interval || useLive.getState().paused) return;
      last = now;
      const ring = buffers.get(channel);
      if (!ring || ring.size < 2) {
        if (lastState !== "waiting") setState((lastState = "waiting"));
        if (lastTotal !== 0) u.setData([[], [], []]);
        lastTotal = 0;
        return;
      }
      if (ring.total === lastTotal) return;
      lastTotal = ring.total;
      if (ring.mode !== lastSource) setSource((lastSource = ring.mode) as "simulation" | "hardware");
      const o = opts.current;
      const n = Math.round(ring.fs * o.seconds);
      // Filter over extra history so the start-up transient falls outside the visible window.
      const extra = o.filter && o.filter.kind !== "none" ? Math.round(ring.fs * 2) : 0;
      const raw = ring.latest(o.trigger !== null ? n * 2 + extra : n + extra);
      let y: Float32Array;
      try {
        y = o.filter ? applyFilter(raw, ring.fs, o.filter) : raw;
      } catch (e) {
        if (lastState !== "error") {
          setError(e instanceof FilterError ? e.message : "Filter failed");
          setState((lastState = "error"));
        }
        return;
      }
      let start = Math.max(0, y.length - n);
      let zero = y.length; // x = 0 is the newest sample (rolling display)
      if (o.trigger !== null) {
        const t = findTrigger(y, o.trigger, Math.floor(n / 2));
        if (t !== null) {
          start = Math.max(0, t - Math.floor(n / 2));
          zero = t;
        }
      }
      const view = y.slice(start, start + n);
      const rawView = o.compareRaw ? raw.slice(start, start + n) : null;
      shown.current = { y: view, fs: ring.fs, unit: ring.unit };
      const d = decimate(view, Math.max(200, el.clientWidth * 2));
      const xs = d.index.map((i) => (start + i - zero) / ring.fs);
      const rs = rawView ? d.index.map((i) => rawView[i]) : d.index.map(() => null);
      u.setData([xs, d.value, rs as number[]]);
      if (lastState !== "ok") setState((lastState = "ok"));
    };
    frame = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      u.destroy();
      plot.current = null;
    };
  }, [channel, height, color, performance, theme]);

  const unit = buffers.get(channel)?.unit;
  return (
    <div className={cn("relative scope-grid rounded-xl", className)} style={{ minHeight: height }}>
      <div ref={host} aria-label={`${channel} waveform${unit ? ` in ${unit}` : ""}${source ? `, ${source} data` : ""}`} role="img" />
      {state === "ok" && source && (
        <span className={cn("pointer-events-none absolute top-1 right-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide", source === "simulation" ? "bg-sim/10 text-sim" : "bg-emerald/10 text-emerald")}>
          {source === "simulation" ? "SIMULATED" : "HARDWARE"} · {unit}
        </span>
      )}
      {state !== "ok" && (
        <div className="absolute inset-0 flex items-center justify-center p-3 text-center text-sm text-mute">
          {state === "error" ? <span className="text-danger">{error}</span> : paused ? "Display paused" : mode === "simulation" ? `Waiting for simulated ${channel} data…` : <NoSensor channel={channel} compact={height < 140} />}
        </div>
      )}
    </div>
  );
});
