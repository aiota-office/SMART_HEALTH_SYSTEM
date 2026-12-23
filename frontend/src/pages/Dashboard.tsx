import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Award, Clock, Cpu, Droplets, Eye, EyeOff, HeartPulse, LayoutDashboard, Maximize2, Server, Thermometer, Video, Wind, Zap } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Waveform } from "../charts/Waveform";
import { ConnectionStatus, ModeBadge, ModeSwitch, PauseButton, RecordingControls, useNow, VitalCard } from "../components/live";
import { Badge, Button, Card, Modal, PageHeader } from "../components/ui";
import { api } from "../services/api";
import { STALE_MS, useLive } from "../stores/live";
import { DEFAULT_WIDGETS, usePrefs } from "../stores/prefs";
import { fmt } from "../utils/measure";

interface DashboardData {
  devices_total: number;
  devices_online: number;
  recent: { id: number; name: string; experiment_code: string; mode: string; duration_s: number }[];
  session_count: number;
  xp: number;
  level: number;
  storage_bytes: number;
}

interface Health {
  uptime_s: number;
  cpu_load_1m: number | null;
  cpu_count: number;
  cpu_temperature_c: number | null;
  memory: { total_mb: number; available_mb: number } | null;
  disk: { total_gb: number; free_gb: number };
  server_time: string;
}

const WAVES = [
  { channel: "ECG", label: "ECG", color: "#22d3ee" },
  { channel: "EEG", label: "EEG", color: "#a78bfa" },
  { channel: "EMG", label: "EMG", color: "#34d399" },
  { channel: "EOG", label: "EOG", color: "#fbbf24" },
];

const WIDGET_NAMES: Record<string, string> = {
  vitals: "Vital signs", waves: "Waveforms", status: "Acquisition status", devices: "Devices",
  recent: "Recent recordings", progress: "Learning progress", system: "System health",
};

function StatusWidget() {
  const { status, lastDataAt, latencyMs, lostPackets, mode, recording, paused } = useLive();
  const now = useNow();
  const health = useQuery({ queryKey: ["health"], queryFn: () => api<Health>("/system/health"), refetchInterval: 15_000 });
  const offset = health.data ? (Date.parse(health.data.server_time) - (health.dataUpdatedAt || Date.now())) / 1000 : null;
  const age = lastDataAt ? Math.max(0, now - lastDataAt) / 1000 : null;
  const rows: [string, React.ReactNode][] = [
    ["Mode", <ModeBadge />],
    ["Connection", <ConnectionStatus />],
    ["Acquisition", status === "open" && age !== null && age * 1000 < STALE_MS ? <Badge tone="success">Receiving</Badge> : <Badge tone="warn">{paused ? "Display paused" : "Idle"}</Badge>],
    ["Last data", lastDataAt ? `${new Date(lastDataAt).toLocaleTimeString()} (${fmt(age, 2)} s ago)` : "None yet"],
    ["Latency (round trip)", latencyMs !== null ? `${latencyMs} ms` : "Not measured"],
    ["Packets lost", mode === "simulation" ? `${lostPackets} (simulated loss)` : "See IoT Devices"],
    ["Clock offset to server", offset === null ? "Unknown" : Math.abs(offset) < 2 ? <Badge tone="success">Synchronised ({fmt(offset, 2)} s)</Badge> : <Badge tone="warn">{fmt(offset, 3)} s off</Badge>],
    ["Recording", recording.active ? <Badge tone="danger">{recording.paused ? "Paused" : "Recording"}</Badge> : "Not recording"],
  ];
  return (
    <Card title="Acquisition status" icon={Zap}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-mute">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <ModeSwitch />
        <PauseButton />
      </div>
    </Card>
  );
}

function SystemWidget() {
  const { data } = useQuery({ queryKey: ["health"], queryFn: () => api<Health>("/system/health"), refetchInterval: 15_000 });
  if (!data) return <Card title="System health" icon={Server}>Loading…</Card>;
  const memUsed = data.memory ? 100 - (data.memory.available_mb / data.memory.total_mb) * 100 : null;
  return (
    <Card title="System health" icon={Server}>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt className="text-mute">CPU load (1 min)</dt>
        <dd className="text-right">{data.cpu_load_1m !== null ? `${fmt(data.cpu_load_1m, 2)} / ${data.cpu_count} cores` : "Not available on this OS"}</dd>
        <dt className="text-mute">CPU temperature</dt>
        <dd className="text-right">{data.cpu_temperature_c !== null ? `${fmt(data.cpu_temperature_c, 3)} °C` : "Not available"}</dd>
        <dt className="text-mute">Memory used</dt>
        <dd className="text-right">{memUsed !== null ? `${memUsed.toFixed(0)} % of ${data.memory!.total_mb} MB` : "Not available"}</dd>
        <dt className="text-mute">Disk free</dt>
        <dd className="text-right">{data.disk.free_gb} / {data.disk.total_gb} GB</dd>
        <dt className="text-mute">Server uptime</dt>
        <dd className="text-right">{Math.floor(data.uptime_s / 3600)} h {Math.floor((data.uptime_s % 3600) / 60)} min</dd>
      </dl>
    </Card>
  );
}

export default function Dashboard() {
  const prefs = usePrefs();
  const [editing, setEditing] = useState(false);
  const [full, setFull] = useState<string | null>(null);
  const recording = useLive((s) => s.recording);
  const { data } = useQuery({ queryKey: ["dashboard"], queryFn: () => api<DashboardData>("/dashboard"), refetchInterval: 10_000 });
  const order = [...prefs.widgets, ...DEFAULT_WIDGETS.filter((w) => !prefs.widgets.includes(w))];

  const move = (w: string, d: number) => {
    const list = [...order];
    const i = list.indexOf(w);
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    prefs.update({ widgets: list });
  };
  const toggle = (w: string) =>
    prefs.update({ hiddenWidgets: prefs.hiddenWidgets.includes(w) ? prefs.hiddenWidgets.filter((x) => x !== w) : [...prefs.hiddenWidgets, w] });

  const widgets: Record<string, React.ReactNode> = {
    vitals: (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <VitalCard k="heart_rate" icon={HeartPulse} accent="text-rose-400" />
        <VitalCard k="spo2" icon={Droplets} accent="text-sky-400" />
        <VitalCard k="respiration_rate" icon={Wind} accent="text-teal" />
        <VitalCard k="temperature" icon={Thermometer} accent="text-amber-400" />
        <VitalCard k="gsr" icon={Zap} accent="text-emerald" />
      </div>
    ),
    waves: (
      <div className="grid gap-3 lg:grid-cols-2">
        {WAVES.map((w) => (
          <Card key={w.channel} title={w.label} actions={<Button size="sm" variant="ghost" icon={Maximize2} aria-label={`Full screen ${w.label}`} onClick={() => setFull(w.channel)} />}>
            <Waveform channel={w.channel} color={w.color} height={prefs.kiosk ? 110 : 140} seconds={5} />
          </Card>
        ))}
      </div>
    ),
    status: <StatusWidget />,
    devices: (
      <Card title="Devices" icon={Cpu} actions={<Link className="text-xs text-accent" to="/devices">Manage</Link>}>
        <p className="text-3xl font-semibold">
          {data?.devices_online ?? "–"} <span className="text-base font-normal text-mute">online of {data?.devices_total ?? "–"} registered</span>
        </p>
        <p className="mt-2 text-sm text-mute">Active experiment: {recording.active ? recording.experiment || recording.name || "free recording" : "none"}</p>
      </Card>
    ),
    recent: (
      <Card title="Recent recordings" icon={Video} actions={<Link className="text-xs text-accent" to="/recordings">All</Link>}>
        {data?.recent.length ? (
          <ul className="divide-y divide-line text-sm">
            {data.recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                <Link to={`/recordings?session=${r.id}`} className="truncate hover:text-accent">{r.name}</Link>
                <Badge tone={r.mode === "simulation" ? "sim" : "success"}>{r.mode}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-mute">No recordings yet. Start one from the Live Monitor or an experiment page.</p>
        )}
      </Card>
    ),
    progress: (
      <Card title="Learning progress" icon={Award} actions={<Link className="text-xs text-accent" to="/achievements">Details</Link>}>
        <p className="text-3xl font-semibold">Level {data?.level ?? "–"}</p>
        <p className="text-sm text-mute">{data?.xp ?? 0} XP · {data?.session_count ?? 0} recordings</p>
      </Card>
    ),
    system: <SystemWidget />,
  };

  const visible = order.filter((w) => !prefs.hiddenWidgets.includes(w));
  const wide = new Set(["vitals", "waves"]);

  return (
    <>
      <PageHeader
        title="Dashboard"
        icon={LayoutDashboard}
        actions={
          <>
            <RecordingControls />
            <Button size="sm" variant={editing ? "primary" : "secondary"} onClick={() => setEditing(!editing)}>
              {editing ? "Done" : "Customise"}
            </Button>
          </>
        }
      />
      {editing && (
        <Card title="Dashboard widgets" className="mb-4">
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {order.map((w) => (
              <li key={w} className="flex items-center justify-between rounded-xl border border-line px-2 py-1">
                <span className="text-sm">{WIDGET_NAMES[w]}</span>
                <span className="flex">
                  <Button size="icon" variant="ghost" aria-label="Move up" onClick={() => move(w, -1)}><ArrowUp className="size-4" /></Button>
                  <Button size="icon" variant="ghost" aria-label="Move down" onClick={() => move(w, 1)}><ArrowDown className="size-4" /></Button>
                  <Button size="icon" variant="ghost" aria-label={prefs.hiddenWidgets.includes(w) ? "Show" : "Hide"} onClick={() => toggle(w)}>
                    {prefs.hiddenWidgets.includes(w) ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        {visible.map((w) => (
          <div key={w} className={wide.has(w) ? "lg:col-span-3" : ""}>
            {widgets[w]}
          </div>
        ))}
      </div>
      <Modal open={!!full} onClose={() => setFull(null)} title={`${full} — full screen`} wide>
        {full && <Waveform channel={full} height={Math.max(260, window.innerHeight - 220)} seconds={10} />}
        <p className="mt-2 flex items-center gap-1 text-xs text-mute"><Clock className="size-3" /> 10 s window. Simulated data is labelled in the header.</p>
      </Modal>
    </>
  );
}
