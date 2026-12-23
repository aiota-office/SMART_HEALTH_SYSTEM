import { BarChart as Bars } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";
import { usePrefs } from "../stores/prefs";

echarts.use([Bars, GridComponent, TooltipComponent, CanvasRenderer]);

const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/** Apache ECharts bar chart, used for EEG relative band power. */
export function BarChart({ labels, values, yLabel }: { labels: string[]; values: (number | null)[]; yLabel: string }) {
  const host = useRef<HTMLDivElement>(null);
  const theme = usePrefs((s) => s.theme);
  useEffect(() => {
    if (!host.current) return;
    const chart = echarts.init(host.current, undefined, { renderer: "canvas" });
    chart.setOption({
      animation: !usePrefs.getState().reducedMotion,
      grid: { left: 52, right: 12, top: 16, bottom: 30 },
      tooltip: { trigger: "axis", valueFormatter: (v: unknown) => (v == null ? "not measurable" : `${(Number(v) * 100).toFixed(1)} %`) },
      xAxis: { type: "category", data: labels, axisLabel: { color: css("--mute") } },
      yAxis: { type: "value", name: yLabel, nameTextStyle: { color: css("--mute") }, max: 1, axisLabel: { color: css("--mute"), formatter: (v: number) => `${v * 100}%` }, splitLine: { lineStyle: { color: css("--line") } } },
      series: [{ type: "bar", data: values, itemStyle: { color: css("--teal"), borderRadius: [6, 6, 0, 0] } }],
    });
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(host.current);
    return () => {
      ro.disconnect();
      chart.dispose();
    };
  }, [labels, values, yLabel, theme]);
  return <div ref={host} className="h-56 w-full" role="img" aria-label={`${yLabel} by band`} />;
}
