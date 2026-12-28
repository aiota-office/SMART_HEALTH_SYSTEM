import { useEffect, useRef } from "react";
import uPlot from "uplot";
import { usePrefs } from "../stores/prefs";
import { resolveColor } from "./colors";

interface Series {
  label: string;
  values: (number | null)[];
  color?: string;
}

interface Props {
  x: number[];
  series: Series[];
  height?: number;
  xLabel: string;
  yLabel: string;
  logY?: boolean;
  marker?: number | null;
  points?: { x: number; y: number }[];
}

const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/** Static plot with labelled axes (used for analytics, spectra and playback). */
export function LineChart({ x, series, height = 220, xLabel, yLabel, logY, marker = null, points }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const theme = usePrefs((s) => s.theme);
  const markerRef = useRef(marker);
  markerRef.current = marker;
  const pointsRef = useRef(points);
  pointsRef.current = points;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const palette = [css("--accent"), css("--warn"), css("--emerald"), css("--ch-eeg")];
    const axis = { stroke: css("--mute"), grid: { stroke: css("--line") }, ticks: { show: false }, font: "11px Inter Variable", labelFont: "11px Inter Variable" };
    const u = new uPlot(
      {
        width: el.clientWidth || 400,
        height,
        legend: { show: series.length > 1 },
        scales: { x: { time: false }, y: logY ? { distr: 3 } : {} },
        axes: [
          { ...axis, label: xLabel, size: 34 },
          { ...axis, label: yLabel, size: 58 },
        ],
        series: [{ label: xLabel }, ...series.map((s, i) => ({ label: s.label, stroke: s.color ? resolveColor(s.color) : palette[i % 4], width: 1.3, points: { show: false } }))],
        hooks: {
          draw: [
            (p) => {
              const ctx = p.ctx;
              if (markerRef.current !== null) {
                const px = p.valToPos(markerRef.current, "x", true);
                ctx.save();
                ctx.strokeStyle = css("--warn");
                ctx.beginPath();
                ctx.moveTo(px, p.bbox.top);
                ctx.lineTo(px, p.bbox.top + p.bbox.height);
                ctx.stroke();
                ctx.restore();
              }
              for (const pt of pointsRef.current ?? []) {
                ctx.save();
                ctx.fillStyle = css("--danger");
                ctx.beginPath();
                ctx.arc(p.valToPos(pt.x, "x", true), p.valToPos(pt.y, "y", true), 3.5 * devicePixelRatio, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }
            },
          ],
        },
      },
      [x, ...series.map((s) => s.values)] as uPlot.AlignedData,
      el,
    );
    plot.current = u;
    const ro = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
    };
  }, [x, series, height, xLabel, yLabel, logY, theme]);

  useEffect(() => {
    plot.current?.redraw(false, false);
  }, [marker, points]);

  return <div ref={host} className="w-full" role="img" aria-label={`${yLabel} against ${xLabel}`} />;
}
