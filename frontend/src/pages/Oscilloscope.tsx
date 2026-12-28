import { Camera, Download, Maximize, Waves } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Waveform, type WaveformHandle } from "../charts/Waveform";
import { ModeSwitch, PauseButton } from "../components/live";
import { Button, Card, Input, Note, PageHeader, Select, Slider, Toggle } from "../components/ui";
import { useLive } from "../stores/live";
import { fmt, measure, saveBlob, toCsv, type Measurements } from "../utils/measure";
import type { FilterKind } from "../utils/signal";
import { CHANNELS } from "./LiveMonitor";
import { cssVar } from "../charts/colors";

const TIMEBASES = [0.5, 1, 2, 4, 8, 15];

export default function Oscilloscope() {
  const [params] = useSearchParams();
  const [sources, setSources] = useState<string[]>([params.get("channel") ?? "ECG"]);
  const [seconds, setSeconds] = useState(4);
  const [filter, setFilter] = useState<FilterKind>("none");
  const [low, setLow] = useState(0.5);
  const [high, setHigh] = useState(40);
  const [compare, setCompare] = useState(false);
  const [triggerOn, setTriggerOn] = useState(false);
  const [triggerLevel, setTriggerLevel] = useState(0.5);
  const [autoScale, setAutoScale] = useState(true);
  const [yMin, setYMin] = useState(-1.5);
  const [yMax, setYMax] = useState(1.5);
  const [cursorsOn, setCursorsOn] = useState(false);
  const [c1, setC1] = useState(-2);
  const [c2, setC2] = useState(-1);
  const [m, setM] = useState<{ ch: string; m: Measurements | null; fs: number; unit: string; n: number }[]>([]);
  const refs = useRef<Record<string, WaveformHandle | null>>({});
  const box = useRef<HTMLDivElement>(null);
  const mode = useLive((s) => s.mode);

  useEffect(() => {
    const t = setInterval(() => {
      setM(sources.map((ch) => {
        const w = refs.current[ch]?.window();
        return { ch, m: w ? measure(w.y, w.fs) : null, fs: w?.fs ?? 0, unit: w?.unit ?? "", n: w?.y.length ?? 0 };
      }));
    }, 500);
    return () => clearInterval(t);
  }, [sources]);

  const cursorMax = triggerOn ? seconds / 2 : 0;
  const cursorMin = triggerOn ? -seconds / 2 : -seconds;
  const displayFilter = { kind: filter, low, high };

  const exportCsv = () => {
    const rows: (string | number)[][] = [["# mode", mode], ["channel", "time_s", "value", "unit"]];
    for (const ch of sources) {
      const w = refs.current[ch]?.window();
      w?.y.forEach((v, i) => rows.push([ch, (i / w.fs).toFixed(4), v, w.unit]));
    }
    saveBlob(new Blob([toCsv(rows)], { type: "text/csv" }), `oscilloscope-${mode}-${Date.now()}.csv`);
  };

  const screenshot = () => {
    const canvases = sources.map((ch) => refs.current[ch]?.canvas()).filter((c): c is HTMLCanvasElement => !!c);
    if (!canvases.length) return;
    const out = document.createElement("canvas");
    out.width = Math.max(...canvases.map((c) => c.width));
    out.height = canvases.reduce((s, c) => s + c.height, 0) + 40;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = cssVar("--panel-solid", "#ffffff");
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.fillStyle = cssVar("--ink", "#0f2340");
    ctx.font = "20px sans-serif";
    ctx.fillText(`AIOTA oscilloscope · ${sources.join(", ")} · ${mode.toUpperCase()} · ${new Date().toLocaleString()}`, 12, 28);
    let y = 40;
    for (const c of canvases) {
      ctx.drawImage(c, 0, y);
      y += c.height;
    }
    out.toBlob((b) => b && saveBlob(b, `oscilloscope-${Date.now()}.png`));
  };

  return (
    <>
      <PageHeader
        title="Digital Oscilloscope"
        subtitle="A software waveform viewer for teaching. Its bandwidth is limited by the sensor sampling rate (shown below), not comparable to a bench oscilloscope."
        icon={Waves}
        actions={<><ModeSwitch /><PauseButton /></>}
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div ref={box} className="space-y-3 bg-bg">
          {sources.map((ch) => (
            <Card key={ch} title={ch}>
              <Waveform
                ref={(h) => { refs.current[ch] = h; }}
                channel={ch}
                seconds={seconds}
                height={sources.length > 1 ? 170 : 300}
                filter={displayFilter}
                compareRaw={compare && filter !== "none"}
                trigger={triggerOn ? triggerLevel : null}
                yRange={autoScale ? null : [yMin, yMax]}
                cursors={cursorsOn ? [c1, c2] : null}
              />
            </Card>
          ))}
          <Card title="Measurements">
            <div className="overflow-x-auto">
              <table className="w-full text-right font-mono text-xs">
                <thead className="text-mute"><tr><th className="text-left">Ch</th><th>Min</th><th>Max</th><th>Pk-pk</th><th>Offset</th><th>RMS</th><th>AC RMS</th><th>Freq (Hz)</th><th>Period (s)</th><th>Rate</th></tr></thead>
                <tbody>
                  {m.map(({ ch, m: x, fs, unit }) => (
                    <tr key={ch} className="border-t border-line">
                      <td className="py-1.5 text-left">{ch} <span className="text-mute">{unit}</span></td>
                      <td>{fmt(x?.min)}</td><td>{fmt(x?.max)}</td><td>{fmt(x?.peakToPeak)}</td><td>{fmt(x?.offset)}</td>
                      <td>{fmt(x?.rms)}</td><td>{fmt(x?.acRms)}</td><td>{fmt(x?.frequency)}</td><td>{fmt(x?.period)}</td>
                      <td>{fs ? `${fs} S/s` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {cursorsOn && (
              <p className="mt-2 font-mono text-xs">Cursors: Δt = {fmt(Math.abs(c2 - c1))} s · 1/Δt = {fmt(1 / Math.abs(c2 - c1 || Infinity))} Hz</p>
            )}
            <p className="mt-2 text-xs text-mute">
              Highest frequency that can be represented = half the sampling rate (Nyquist). Frequency is estimated from mean-crossings and is unreliable for irregular signals.
            </p>
          </Card>
        </div>
        <div className="space-y-3">
          <Card title="Sources" actions={<Link to={`/anatomy?source=${sources[0]}`} className="text-xs text-accent underline">Show {sources[0]} on 3D body</Link>}>
            <div className="flex flex-wrap gap-2">
              {CHANNELS.map((c) => (
                <button key={c.id} aria-pressed={sources.includes(c.id)}
                  onClick={() => setSources((s) => (s.includes(c.id) ? (s.length > 1 ? s.filter((x) => x !== c.id) : s) : s.length < 4 ? [...s, c.id] : s))}
                  className={`min-h-10 rounded-xl border px-2.5 text-xs ${sources.includes(c.id) ? "border-accent bg-accent/15 text-accent" : "border-line text-mute"}`}>
                  {c.id}
                </button>
              ))}
            </div>
          </Card>
          <Card title="Horizontal and vertical">
            <label className="mb-3 block text-xs text-mute">Time base (window)
              <Select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>{TIMEBASES.map((t) => <option key={t} value={t}>{t} s</option>)}</Select>
            </label>
            <Toggle checked={autoScale} onChange={setAutoScale} label="Auto vertical scale" />
            {!autoScale && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-mute">Min<Input type="number" step="any" value={yMin} onChange={(e) => setYMin(Number(e.target.value))} /></label>
                <label className="text-xs text-mute">Max<Input type="number" step="any" value={yMax} onChange={(e) => setYMax(Number(e.target.value))} /></label>
              </div>
            )}
          </Card>
          <Card title="Trigger and cursors">
            <Toggle checked={triggerOn} onChange={setTriggerOn} label="Rising-edge trigger" />
            {triggerOn && <label className="block text-xs text-mute">Level (signal units)<Input type="number" step="any" value={triggerLevel} onChange={(e) => setTriggerLevel(Number(e.target.value))} /></label>}
            <Toggle checked={cursorsOn} onChange={setCursorsOn} label="Time cursors" />
            {cursorsOn && (
              <>
                <Slider label="Cursor A" value={c1} min={cursorMin} max={cursorMax} step={0.01} unit="s" onChange={setC1} />
                <Slider label="Cursor B" value={c2} min={cursorMin} max={cursorMax} step={0.01} unit="s" onChange={setC2} />
              </>
            )}
          </Card>
          <Card title="Display filter">
            <Select value={filter} onChange={(e) => setFilter(e.target.value as FilterKind)} aria-label="Filter">
              <option value="none">Raw (no filter)</option>
              <option value="lowpass">Low-pass</option>
              <option value="highpass">High-pass</option>
              <option value="bandpass">Band-pass</option>
              <option value="notch50">50 Hz notch</option>
              <option value="notch60">60 Hz notch</option>
              <option value="moving_average">Moving average (20 ms)</option>
            </Select>
            {(filter === "highpass" || filter === "bandpass") && <label className="mt-2 block text-xs text-mute">Low cutoff (Hz)<Input type="number" step="any" value={low} onChange={(e) => setLow(Number(e.target.value))} /></label>}
            {(filter === "lowpass" || filter === "bandpass") && <label className="mt-2 block text-xs text-mute">High cutoff (Hz)<Input type="number" step="any" value={high} onChange={(e) => setHigh(Number(e.target.value))} /></label>}
            <Toggle checked={compare} onChange={setCompare} label="Overlay raw signal" disabled={filter === "none"} />
            <p className="text-xs text-mute">Display only (2nd-order IIR). Recorded data stays raw.</p>
          </Card>
          <div className="grid grid-cols-3 gap-2">
            <Button icon={Camera} onClick={screenshot}>PNG</Button>
            <Button icon={Download} onClick={exportCsv}>CSV</Button>
            <Button icon={Maximize} onClick={() => box.current?.requestFullscreen?.()} aria-label="Full screen" />
          </div>
          {mode === "simulation" && <Note tone="sim">Showing simulated signals. Exports are labelled “simulation”.</Note>}
        </div>
      </div>
    </>
  );
}
