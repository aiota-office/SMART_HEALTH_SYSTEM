import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ScanHeart } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { BodyTwin, SPOTS, useSpotStates } from "../components/BodyTwin";
import { Badge, Card, Loading, Note, PageHeader, Tabs } from "../components/ui";
import { api } from "../services/api";
import { useLive } from "../stores/live";
import { usePrefs } from "../stores/prefs";

const TwinBody3D = lazy(() => import("../anatomy/TwinBody3D"));
import type { Device, SensorItem } from "../types";

interface Acq { serial: { running: boolean; port: string | null }; mqtt: { configured: boolean; connected: boolean } }
type Selected = { kind: "sensor"; item: SensorItem } | { kind: "device"; item: Device } | { kind: "core"; name: string; detail: string; ok: boolean | null };

/**
 * 2D twin drawn from the real registry: links appear only where a sensor is mapped to a device,
 * and animate only while that device is online. Nothing is drawn from assumptions.
 */
type TwinView = "3d" | "body" | "hardware";
const VIEW_KEY = "aiota-twin-view";

export default function Twin() {
  const performance = usePrefs((s) => s.performance);
  // 3D is loaded on demand; performance mode (Raspberry Pi) starts on the light 2D view.
  const [view, setViewState] = useState<TwinView>(() => (localStorage.getItem(VIEW_KEY) as TwinView | null) ?? (performance ? "body" : "3d"));
  const setView = (v: TwinView) => {
    setViewState(v);
    localStorage.setItem(VIEW_KEY, v);
  };
  return (
    <>
      <PageHeader title="Digital Twin" subtitle="3D body: rotate, use isometric views and inspect each part with the kit's live sensor points. Body: the same points in a light 2D view. Hardware: the live device topology from the registry." icon={ScanHeart}
        actions={<Tabs value={view} onChange={setView} items={[{ value: "3d", label: "3D body" }, { value: "body", label: "2D body" }, { value: "hardware", label: "Hardware" }]} />} />
      {view === "3d" ? (
        <Suspense fallback={<Loading rows={4} />}>
          <TwinBody3D />
        </Suspense>
      ) : view === "body" ? <BodyView /> : <HardwareTwin />}
    </>
  );
}

function BodyView() {
  const [sel, setSel] = useState<string>("heart");
  const states = useSpotStates();
  const spot = SPOTS.find((s) => s.id === sel) ?? SPOTS[0];
  const st = states[spot.id];
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card><BodyTwin selected={sel} onSelect={setSel} /></Card>
      <div className="space-y-4">
        <Card title={spot.title} icon={spot.icon}>
          <div className="space-y-2 text-sm">
            <p className="font-mono text-2xl font-semibold">{st.value}</p>
            <p>{st.tone === "hw" ? <Badge tone="success">hardware</Badge> : st.tone === "sim" ? <Badge tone="sim">simulated</Badge> : <Badge>not connected</Badge>} <span className="text-mute">{st.note}</span></p>
            <p className="text-mute">Board: {spot.board}</p>
            <p>{spot.what}</p>
            <Link to={spot.link} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Open its lab <ArrowRight className="size-3.5" /></Link>
          </div>
        </Card>
        <Card title="All sensors">
          <ul className="space-y-1 text-sm">
            {SPOTS.map((s) => (
              <li key={s.id}>
                <button onClick={() => setSel(s.id)} className={"flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-hover " + (s.id === sel ? "bg-accent/10" : "")}>
                  <span className="flex items-center gap-2"><s.icon className="size-4 text-accent" />{s.title}</span>
                  <span className="text-mute">{states[s.id].value}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function HardwareTwin() {
  const devices = useQuery({ queryKey: ["devices"], queryFn: () => api<Device[]>("/devices"), refetchInterval: 5000 });
  const sensors = useQuery({ queryKey: ["sensors"], queryFn: () => api<SensorItem[]>("/sensors"), refetchInterval: 5000 });
  const acq = useQuery({ queryKey: ["acquisition"], queryFn: () => api<Acq>("/system/acquisition"), refetchInterval: 5000 });
  const status = useLive((s) => s.status);
  const scalars = useLive((s) => s.scalars);
  const mode = useLive((s) => s.mode);
  const [sel, setSel] = useState<Selected | null>(null);

  const measuring = (sensors.data ?? []).filter((s) => !["DISPLAY", "GATEWAY", "MCU"].includes(s.type));
  const devs = devices.data ?? [];
  const rowH = 52;
  const height = Math.max(measuring.length, devs.length, 4) * rowH + 60;
  const sy = (i: number) => 40 + i * rowH;
  const dy = (i: number) => 40 + i * rowH * (Math.max(measuring.length, 1) / Math.max(devs.length, 1));
  const core = [
    { id: "mqtt", label: "MQTT broker", ok: acq.data?.mqtt.configured ? acq.data.mqtt.connected : null, detail: acq.data?.mqtt.configured ? (acq.data.mqtt.connected ? "Connected" : "Configured but not connected") : "Not configured (AIOTA_MQTT_HOST)" },
    { id: "serial", label: "USB serial", ok: acq.data?.serial.running ?? null, detail: acq.data?.serial.running ? `Reading ${acq.data.serial.port}` : "Not running" },
    { id: "api", label: "FastAPI server (Raspberry Pi)", ok: status === "open", detail: status === "open" ? "WebSocket connected" : "WebSocket not connected" },
    { id: "screen", label: "Touchscreen / browsers", ok: status === "open", detail: "This browser session" },
  ];
  const cy = (i: number) => height / 2 - 120 + i * 80;
  const okColor = (ok: boolean | null) => (ok ? "var(--emerald)" : ok === false ? "var(--danger)" : "var(--mute)");

  return (
    <>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <div className="overflow-x-auto">
            <svg viewBox={`0 0 980 ${height}`} className="min-w-[760px]" role="img" aria-label="System topology">
              <text x="20" y="22" fill="var(--mute)" fontSize="12">SENSORS</text>
              <text x="360" y="22" fill="var(--mute)" fontSize="12">CONTROLLER NODES</text>
              <text x="700" y="22" fill="var(--mute)" fontSize="12">GATEWAY AND SERVER</text>
              {measuring.map((s, i) => {
                const d = devs.findIndex((x) => x.id === s.device_id);
                const online = d >= 0 && devs[d].online;
                return d >= 0 ? <path key={`l${s.id}`} d={`M250 ${sy(i)} C 300 ${sy(i)}, 300 ${dy(d)}, 350 ${dy(d)}`} stroke={online ? "var(--accent)" : "var(--line)"} strokeWidth="2" fill="none" className={online ? "flow" : ""} /> : null;
              })}
              {devs.map((d, i) => {
                const target = d.connection === "serial" ? 1 : 0;
                return <path key={`c${d.id}`} d={`M590 ${dy(i)} C 640 ${dy(i)}, 640 ${cy(target)}, 690 ${cy(target)}`} stroke={d.online ? "var(--emerald)" : "var(--line)"} strokeWidth="2" fill="none" className={d.online ? "flow" : ""} />;
              })}
              {[0, 1].map((i) => <path key={`k${i}`} d={`M960 ${cy(i)} C 975 ${cy(i)}, 975 ${cy(2)}, 960 ${cy(2)}`} stroke={core[i].ok ? "var(--emerald)" : "var(--line)"} strokeWidth="2" fill="none" />)}
              <path d={`M825 ${cy(2) + 22} L 825 ${cy(3) - 22}`} stroke={core[2].ok ? "var(--emerald)" : "var(--line)"} strokeWidth="2" className={core[2].ok ? "flow" : ""} />
              {measuring.map((s, i) => (
                <g key={s.id} className="cursor-pointer" onClick={() => setSel({ kind: "sensor", item: s })}>
                  <rect x="20" y={sy(i) - 20} width="230" height="40" rx="10" fill="var(--panel-solid)" stroke={s.status === "connected" ? "var(--accent)" : "var(--line)"} />
                  <circle cx="36" cy={sy(i)} r="5" fill={s.status === "connected" ? "var(--emerald)" : "var(--mute)"} />
                  <text x="48" y={sy(i) - 3} fill="var(--ink)" fontSize="11">{s.name.slice(0, 30)}</text>
                  <text x="48" y={sy(i) + 12} fill="var(--mute)" fontSize="10">{s.type} · {s.device_id ? "mapped" : "not mapped"}</text>
                </g>
              ))}
              {devs.map((d, i) => (
                <g key={d.id} className="cursor-pointer" onClick={() => setSel({ kind: "device", item: d })}>
                  <rect x="350" y={dy(i) - 20} width="240" height="40" rx="10" fill="var(--panel-solid)" stroke={d.online ? "var(--emerald)" : "var(--line)"} />
                  <circle cx="366" cy={dy(i)} r="5" fill={d.online ? "var(--emerald)" : "var(--mute)"} />
                  <text x="378" y={dy(i) - 3} fill="var(--ink)" fontSize="11">{d.name.slice(0, 28)}</text>
                  <text x="378" y={dy(i) + 12} fill="var(--mute)" fontSize="10">{d.controller} · fw {d.firmware_version || "?"} · {d.connection}</text>
                </g>
              ))}
              {!devs.length && <text x="360" y="60" fill="var(--mute)" fontSize="12">No devices registered</text>}
              {core.map((c, i) => (
                <g key={c.id} className="cursor-pointer" onClick={() => setSel({ kind: "core", name: c.label, detail: c.detail, ok: c.ok })}>
                  <rect x="690" y={cy(i) - 22} width="270" height="44" rx="10" fill="var(--panel-solid)" stroke={okColor(c.ok)} />
                  <circle cx="706" cy={cy(i)} r="5" fill={okColor(c.ok)} />
                  <text x="718" y={cy(i) - 3} fill="var(--ink)" fontSize="12">{c.label}</text>
                  <text x="718" y={cy(i) + 13} fill="var(--mute)" fontSize="10">{c.detail.slice(0, 38)}</text>
                </g>
              ))}
            </svg>
          </div>
          <p className="mt-2 text-xs text-mute">Animated links mean the device sent data in the last 15 s. Grey links are configured but idle. Power state is not measured by the current hardware.</p>
        </Card>
        <div className="space-y-4">
          <Card title="Details">
            {!sel ? <p className="text-sm text-mute">Select a component.</p> : sel.kind === "sensor" ? (
              <div className="space-y-1 text-sm">
                <p className="font-medium">{sel.item.name}</p>
                <p>SKU {sel.item.sku} · type {sel.item.type} · quantity {sel.item.quantity}</p>
                <p>Status: {sel.item.status === "connected" ? <Badge tone="success">connected</Badge> : <Badge>not connected</Badge>}</p>
                <Link className="text-accent underline" to="/experiments">Wiring diagrams in experiments</Link>
              </div>
            ) : sel.kind === "device" ? (
              <div className="space-y-1 text-sm">
                <p className="font-medium">{sel.item.name} <span className="font-mono text-xs text-mute">{sel.item.device_uid}</span></p>
                <p>{sel.item.controller} · rev {sel.item.hardware_revision || "?"} · firmware {sel.item.firmware_version || "unknown"}</p>
                <p>Capabilities: {sel.item.capabilities.join(", ") || "none"}</p>
                <p>Packets {sel.item.packets_received} received, {sel.item.packets_lost} lost</p>
                <p>Last heartbeat: {sel.item.last_heartbeat ? new Date(sel.item.last_heartbeat).toLocaleString() : "never"}</p>
                <Link className="text-accent underline" to="/devices">Manage device</Link>
              </div>
            ) : (
              <div className="text-sm"><p className="font-medium">{sel.name}</p><p>{sel.detail}</p></div>
            )}
          </Card>
          <Card title="Live measurement summary">
            {Object.keys(scalars).length ? (
              <ul className="space-y-1 text-sm">{Object.entries(scalars).map(([k, v]) => <li key={k} className="flex justify-between"><span className="text-mute">{k}</span><span>{v.value ?? "—"} {v.unit}</span></li>)}</ul>
            ) : <p className="text-sm text-mute">No measurements received.</p>}
            {mode === "simulation" && <div className="mt-2"><Note tone="sim">These are simulated values from the software generator, not from the devices drawn above.</Note></div>}
          </Card>
        </div>
      </div>
    </>
  );
}
