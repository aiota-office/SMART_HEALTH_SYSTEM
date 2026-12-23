import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, FileText, Maximize, Minimize, Plus, ShieldAlert, Terminal, Thermometer, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LineChart } from "../charts/LineChart";
import { Waveform } from "../charts/Waveform";
import { HardwarePanel } from "../components/HardwarePanel";
import { ModeBadge, ModeSwitch, RecordingControls, useNow } from "../components/live";
import { Badge, Button, Card, Input, Note, PageHeader, Select, Toggle } from "../components/ui";
import { api, download, patch } from "../services/api";
import { useLive } from "../stores/live";
import { toast } from "../stores/toast";
import type { Calibration } from "../types";
import { fmt } from "../utils/measure";

const STALE_MS = 5000;
interface RawLine { at: string; kind: "reading" | "frame" | "text" | "invalid"; text: string; detail: string }
interface HistoryPoint { t: string; mode: string; device_uid: string; surface_c: number; ambient_c: number; stable: boolean }
interface ObsRow { time: string; site: string; surface: number; ambient: number; stable: boolean }

function Metric({ label, value, unit, hint, tone }: { label: string; value: string; unit?: string; hint?: string; tone?: "ok" | "warn" }) {
  return (
    <div className="glass rounded-2xl border border-line p-3.5">
      <p className="text-xs text-mute">{label}</p>
      <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${tone === "warn" ? "text-warn" : tone === "ok" ? "text-emerald" : ""}`}>
        {value}{unit && value !== "—" && <span className="ml-1 text-sm font-normal text-mute">{unit}</span>}
      </p>
      {hint && <p className="mt-0.5 text-[11px] text-mute">{hint}</p>}
    </div>
  );
}

function RawViewer() {
  const [paused, setPaused] = useState(false);
  const raw = useQuery({ queryKey: ["hardware-raw"], queryFn: () => api<RawLine[]>("/hardware/raw?limit=60"), refetchInterval: paused ? false : 1500 });
  const color = { reading: "text-emerald", frame: "text-accent", text: "text-mute", invalid: "text-danger" };
  return (
    <Card title="Raw serial messages" icon={Terminal} actions={<Toggle checked={paused} onChange={setPaused} label="Pause" />}>
      <div className="h-56 overflow-y-auto rounded-xl bg-black/40 p-2 font-mono text-[11px] leading-5" aria-live="off">
        {raw.data?.length ? raw.data.map((l, i) => (
          <div key={`${l.at}-${i}`} className={color[l.kind]}>
            <span className="text-slate-500">{new Date(l.at).toLocaleTimeString()} [{l.kind}]</span> {l.text}
            {l.detail && <span className="text-warn"> ← {l.detail}</span>}
          </div>
        )) : <p className="text-mute">No serial lines received yet.</p>}
      </div>
      <p className="mt-1 text-xs text-mute">Green: valid reading · grey: text (start-up messages) · red: rejected line with the reason.</p>
    </Card>
  );
}

export default function TemperatureLab() {
  const mode = useLive((s) => s.mode);
  const hw = useLive((s) => s.hardware);
  const reading = useLive((s) => s.sensors.MLX90614);
  const lastSession = useLive((s) => s.lastSessionId);
  const now = useNow(1000);
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [minutes, setMinutes] = useState(60);
  const [rows, setRows] = useState<ObsRow[]>([]);
  const [site, setSite] = useState("Forehead");
  const [conclusion, setConclusion] = useState("");
  const arrivals = useRef<number[]>([]);

  useEffect(() => {
    if (!reading) return;
    arrivals.current = [...arrivals.current, reading.at].slice(-10);
  }, [reading]);
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  const calibration = useQuery({ queryKey: ["calibration", "temp-001"], queryFn: () => api<Calibration[]>("/calibration?sensor_uid=temp-001") });
  const history = useQuery({ queryKey: ["mlx-history", minutes], queryFn: () => api<{ count: number; points: HistoryPoint[] }>(`/hardware/history?minutes=${minutes}`), refetchInterval: 10_000 });
  const chart = useMemo(() => {
    const pts = history.data?.points ?? [];
    if (!pts.length) return null;
    const t0 = Date.parse(pts[0].t);
    return {
      x: pts.map((p) => (Date.parse(p.t) - t0) / 60000),
      series: [{ label: "surface °C", values: pts.map((p) => p.surface_c) }, { label: "ambient °C", values: pts.map((p) => p.ambient_c) }],
      sim: pts.some((p) => p.mode === "simulation"),
      start: new Date(t0).toLocaleString(),
    };
  }, [history.data]);

  const fresh = !!reading && now - reading.at < STALE_MS;
  const d = fresh ? reading!.data : null;
  const num = (k: string) => (d && typeof d[k] === "number" ? (d[k] as number) : null);
  const intervals = arrivals.current.slice(1).map((t, i) => t - arrivals.current[i]);
  const rate = intervals.length >= 2 ? 1000 / (intervals.reduce((a, b) => a + b, 0) / intervals.length) : null;
  const active = calibration.data?.find((c) => c.active);
  const sourceLabel = reading?.mode === "simulation" ? (mode === "hardware" ? "mock USB device (simulated)" : "simulator") : "MLX90614 over USB";

  const save = useMutation({
    mutationFn: (sid: number) => patch<{ xp_gained: number }>(`/sessions/${sid}`, {
      observations: ["Site | Time | Surface (°C) | Ambient (°C) | Stable", ...rows.map((r) => `${r.site} | ${r.time} | ${r.surface.toFixed(2)} | ${r.ambient.toFixed(2)} | ${r.stable ? "yes" : "no"}`), "", `Conclusion: ${conclusion}`].join("\n"),
    }),
    onSuccess: (r) => toast(r.xp_gained ? `Observations saved. +${r.xp_gained} XP` : "Observations saved to the recording", "success"),
  });

  let banner: React.ReactNode;
  if (mode === "simulation") banner = <Note tone="sim">Simulation mode: values come from the software simulator, not the sensor. Switch to Hardware to use the connected MLX90614.</Note>;
  else if (!hw || hw.state === "disconnected") banner = <Note tone="warn">Hardware mode, but no device is connected. Connect the Arduino below — no values are shown until real readings arrive.</Note>;
  else if (hw.state === "reconnecting") banner = <Note tone="warn">The USB link was lost and is reconnecting. Hardware is unavailable; nothing is substituted.</Note>;
  else if (!fresh) banner = <Note tone="warn">Connected, but no valid reading in the last {STALE_MS / 1000} s — the data is stale. Check the sensor wiring (SDA → D20, SCL → D21).</Note>;

  return (
    <div ref={box} className={full ? "h-full overflow-y-auto bg-bg p-4" : ""}>
      <PageHeader
        title="Body Surface Temperature — MLX90614"
        subtitle="Live infrared skin-surface temperature from the DFRobot Gravity MLX90614-DCC on an Arduino Mega over USB."
        icon={Thermometer}
        actions={<>
          <ModeBadge large />
          <ModeSwitch />
          <Button icon={full ? Minimize : Maximize} onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.())}>{full ? "Exit full screen" : "Full screen"}</Button>
        </>}
      />
      <div className="mb-4 space-y-2">
        {banner}
        <Note tone="warn"><ShieldAlert className="mr-1 inline size-4" />This is skin <b>surface</b> temperature, which is normally a few degrees below core body temperature. It is not a clinical or core temperature reading.</Note>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Metric label="Surface temperature" value={fmt(num("surface_c"), 4)} unit="°C" hint={fresh ? sourceLabel : "unavailable"} />
        <Metric label="Surface temperature" value={fmt(num("surface_f"), 4)} unit="°F" />
        <Metric label="Ambient (sensor die)" value={fmt(num("ambient_c"), 4)} unit="°C" />
        <Metric label="Minimum (buffer)" value={fmt(num("minimum_c"), 4)} unit="°C" />
        <Metric label="Maximum (buffer)" value={fmt(num("maximum_c"), 4)} unit="°C" />
        <Metric label="Variation" value={fmt(num("variation_c"), 2)} unit="°C" />
        <Metric label="Reading stability" value={d ? (d.stable ? "Stable" : "Unstable") : "—"} tone={d ? (d.stable ? "ok" : "warn") : undefined} hint="reported by the firmware" />
        <Metric label="Thermal stabilisation" value={d ? (d.warmed_up ? "Warmed up" : "Warming up") : "—"} tone={d ? (d.warmed_up ? "ok" : "warn") : undefined} />
        <Metric label="Samples per output" value={d ? String(d.samples) : "—"} hint="firmware averaging buffer" />
        <Metric label="Output rate (measured)" value={fresh && rate ? fmt(rate, 2) : "—"} unit="Hz" hint="from arrival times" />
        <Metric label="Sampling frequency" value="4" unit="Hz" hint="configured in firmware, not reported by the sensor" />
        <Metric label="Calibration" value={active?.validated ? "Validated" : "Factory only"} tone={active?.validated ? "ok" : undefined}
          hint={active ? `profile #${active.id}${active.validated ? "" : " (not validated)"}` : "no user calibration applied"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <div className="space-y-4">
          <Card title="Real-time surface temperature (last 2 minutes)" actions={<RecordingControls experiment="bt" defaultName="Body surface temperature" />}>
            <Waveform channel="TEMP" seconds={120} height={full ? 300 : 220} color="#facc15" />
            <p className="mt-1 text-xs text-mute">One averaged point per output line (≈1 per second). Unit °C.</p>
          </Card>
          <Card title="Historical temperature" actions={<>
            <Select className="w-36" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="History range">
              <option value={10}>Last 10 min</option><option value={60}>Last hour</option><option value={1440}>Last 24 h</option><option value={10080}>Last 7 days</option>
            </Select>
            <Button size="sm" icon={Download} onClick={() => download(`/hardware/history.csv?minutes=${minutes}`, "mlx90614-history.csv")}>CSV</Button>
          </>}>
            {chart ? (
              <>
                <LineChart x={chart.x} series={chart.series} xLabel={`Minutes since ${chart.start}`} yLabel="Temperature (°C)" height={220} />
                <p className="mt-1 text-xs text-mute">{history.data?.count} stored readings from USB devices.{chart.sim && " Includes mock-device (simulated) readings."} Simulator readings are not stored.</p>
              </>
            ) : <p className="text-sm text-mute">No stored sensor readings in this period. History fills as soon as a USB device sends data.</p>}
          </Card>
          <RawViewer />
        </div>
        <div className="space-y-4">
          <HardwarePanel compact />
          <Card title="Observation table">
            <div className="flex gap-2">
              <Input value={site} onChange={(e) => setSite(e.target.value)} aria-label="Measurement site" placeholder="Site (e.g. forehead, wrist)" />
              <Button icon={Plus} disabled={!d} onClick={() => setRows([...rows, { time: new Date().toLocaleTimeString(), site, surface: num("surface_c")!, ambient: num("ambient_c")!, stable: !!d!.stable }])}>Add reading</Button>
            </div>
            {rows.length > 0 && (
              <table className="mt-3 w-full text-left text-sm">
                <thead className="text-xs text-mute"><tr><th>Site</th><th>Time</th><th>Surface °C</th><th>Ambient °C</th><th>Stable</th><th /></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="py-1.5">{r.site}</td><td>{r.time}</td><td className="font-mono">{r.surface.toFixed(2)}</td><td className="font-mono">{r.ambient.toFixed(2)}</td><td>{r.stable ? "yes" : "no"}</td>
                    <td><Button size="icon" variant="ghost" aria-label="Remove row" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            <label className="mt-3 block text-xs text-mute">Conclusion<Input value={conclusion} onChange={(e) => setConclusion(e.target.value)} aria-label="Conclusion" /></label>
            <p className="mt-2 text-xs text-mute">Record a session, add readings for each site, then save them to the recording.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="primary" disabled={!lastSession || !rows.length || conclusion.trim().length < 10} loading={save.isPending} onClick={() => lastSession && save.mutate(lastSession)}>
                {lastSession ? `Save to recording #${lastSession}` : "Record a session first"}
              </Button>
              {lastSession && <>
                <Button icon={FileText} onClick={() => download(`/reports/${lastSession}.pdf`, "temperature-report.pdf")}>PDF report</Button>
                <Button onClick={() => download(`/reports/${lastSession}.csv`, "temperature-session.csv")}>Session CSV</Button>
              </>}
            </div>
          </Card>
          <Card title="Experiment">
            <p className="text-sm">Theory, wiring (VCC → 5V, GND → GND, SDA → D20, SCL → D21), viva and safety are in the experiment guide.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link to="/experiments/bt" className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm">Experiment guide</Link>
              <Link to="/anatomy?source=TEMP" className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm">Show on 3D body</Link>
              <Link to="/calibration" className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm">Calibration</Link>
            </div>
            <div className="mt-2 flex items-center gap-2 text-xs text-mute">Source: <Badge tone={reading?.mode === "hardware" ? "success" : "sim"}>{reading ? sourceLabel : "none"}</Badge></div>
          </Card>
        </div>
      </div>
    </div>
  );
}
