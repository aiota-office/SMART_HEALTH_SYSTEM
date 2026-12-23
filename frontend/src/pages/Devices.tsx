import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Cpu, Plug, Plus, RefreshCw, Trash2, Usb } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Badge, Button, Card, Empty, Input, Label, Loading, Modal, Note, PageHeader, Select, Table, Textarea } from "../components/ui";
import { api, del, post, put } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { useLive } from "../stores/live";
import { toast } from "../stores/toast";
import type { Device, SensorItem } from "../types";

const CONTROLLERS = ["ATmega2560", "ESP32", "RaspberryPi", "XIAO-ESP32C6", "Simulated"] as const;
const CAPS = ["ECG", "EEG", "EMG", "EOG", "PPG", "SPO2", "HR", "RESP", "RADAR", "GSR", "TEMP"];

const schema = z.object({
  device_uid: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, "Letters, digits, - and _ only"),
  name: z.string().min(1, "Required").max(120),
  group_name: z.string().max(80),
  controller: z.enum(CONTROLLERS),
  connection: z.enum(["mqtt", "serial"]),
  hardware_revision: z.string().max(32),
  capabilities: z.array(z.string()),
  config: z.string().refine((s) => { try { return typeof JSON.parse(s || "{}") === "object"; } catch { return false; } }, "Must be a JSON object"),
});
type Form = z.infer<typeof schema>;

interface Acquisition {
  serial: { running: boolean; port: string | null; baud: number | null; frames: number; bad_frames: number; error: string | null };
  mqtt: { configured: boolean; connected: boolean };
  accepted: number;
  rejected: number;
}

function DeviceForm({ device, onDone }: { device?: Device; onDone: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, watch, setValue, formState } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: device
      ? { ...device, controller: device.controller as Form["controller"], connection: device.connection as Form["connection"], config: JSON.stringify(device.config, null, 2) }
      : { device_uid: "", name: "", group_name: "", controller: "ESP32", connection: "mqtt", hardware_revision: "", capabilities: [], config: "{}" },
  });
  const caps = watch("capabilities");
  const save = useMutation({
    mutationFn: (f: Form) => {
      const body = { ...f, config: JSON.parse(f.config || "{}") };
      return device ? put(`/devices/${device.id}`, body) : post("/devices", body);
    },
    onSuccess: () => { toast(device ? "Device updated" : "Device registered", "success"); void qc.invalidateQueries({ queryKey: ["devices"] }); onDone(); },
  });
  return (
    <form className="space-y-3" onSubmit={handleSubmit((f) => save.mutate(f))}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Label error={formState.errors.device_uid?.message}>Device ID (used in MQTT topics)<Input disabled={!!device} {...register("device_uid")} /></Label>
        <Label error={formState.errors.name?.message}>Name<Input {...register("name")} /></Label>
        <Label>Group<Input {...register("group_name")} placeholder="Bench 1" /></Label>
        <Label>Hardware revision<Input {...register("hardware_revision")} /></Label>
        <Label>Controller<Select {...register("controller")}>{CONTROLLERS.map((c) => <option key={c}>{c}</option>)}</Select></Label>
        <Label>Connection<Select {...register("connection")}><option value="mqtt">MQTT (Wi-Fi)</option><option value="serial">USB serial</option></Select></Label>
      </div>
      <fieldset>
        <legend className="mb-1 text-xs text-mute">Capabilities (what this node can measure)</legend>
        <div className="flex flex-wrap gap-2">
          {CAPS.map((c) => (
            <button type="button" key={c} aria-pressed={caps.includes(c)} onClick={() => setValue("capabilities", caps.includes(c) ? caps.filter((x) => x !== c) : [...caps, c])}
              className={`min-h-9 rounded-lg border px-2.5 text-xs ${caps.includes(c) ? "border-accent text-accent" : "border-line text-mute"}`}>{c}</button>
          ))}
        </div>
      </fieldset>
      <Label error={formState.errors.config?.message} hint="Published to the device's config topic (retained) when MQTT is connected.">
        Configuration (JSON)<Textarea className="font-mono text-xs" {...register("config")} />
      </Label>
      <Button type="submit" variant="primary" loading={save.isPending}>{device ? "Save changes" : "Register device"}</Button>
    </form>
  );
}

function SerialPanel({ acq }: { acq?: Acquisition }) {
  const qc = useQueryClient();
  const ports = useQuery({ queryKey: ["ports"], queryFn: () => api<{ port: string; description: string }[]>("/system/serial/ports") });
  const [port, setPort] = useState("");
  const [baud, setBaud] = useState(115200);
  const refresh = () => qc.invalidateQueries({ queryKey: ["acquisition"] });
  const start = useMutation({ mutationFn: () => post("/system/serial/start", { port, baud }), onSuccess: () => { toast(`Reading ${port}`, "success"); void refresh(); } });
  const stop = useMutation({ mutationFn: () => post("/system/serial/stop"), onSuccess: () => void refresh() });
  const s = acq?.serial;
  return (
    <Card title="Direct USB serial acquisition" icon={Usb} actions={<Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => ports.refetch()}>Ports</Button>}>
      <p className="mb-3 text-xs text-mute">For a Mega connected by USB to the computer running the server. The device ID inside the frames must be registered.</p>
      <div className="flex flex-wrap gap-2">
        <Select className="max-w-60" value={port} onChange={(e) => setPort(e.target.value)} aria-label="Serial port">
          <option value="">{ports.data?.length ? "Choose port…" : "No serial ports found"}</option>
          {ports.data?.map((p) => <option key={p.port} value={p.port}>{p.port} — {p.description}</option>)}
        </Select>
        <Select className="max-w-32" value={baud} onChange={(e) => setBaud(Number(e.target.value))} aria-label="Baud rate">
          {[9600, 19200, 38400, 57600, 115200, 230400].map((b) => <option key={b} value={b}>{b}</option>)}
        </Select>
        {s?.running ? <Button variant="danger" loading={stop.isPending} onClick={() => stop.mutate()}>Stop</Button> : <Button variant="primary" disabled={!port} loading={start.isPending} onClick={() => start.mutate()}>Start</Button>}
      </div>
      {s && <p className="mt-2 text-xs text-mute">Status: {s.running ? `reading ${s.port} @ ${s.baud}` : "stopped"} · good frames {s.frames} · rejected frames {s.bad_frames}{s.error ? ` · error: ${s.error}` : ""}</p>}
      {baud === 9600 && <Note tone="warn">9600 bps carries scalar or reduced-rate data only — not full-rate waveforms.</Note>}
    </Card>
  );
}

export default function Devices() {
  const user = useAuth((s) => s.user);
  const manage = can(user, "devices.manage");
  const qc = useQueryClient();
  const devices = useQuery({ queryKey: ["devices"], queryFn: () => api<Device[]>("/devices"), refetchInterval: 5000 });
  const sensors = useQuery({ queryKey: ["sensors"], queryFn: () => api<SensorItem[]>("/sensors"), refetchInterval: 10000 });
  const acq = useQuery({ queryKey: ["acquisition"], queryFn: () => api<Acquisition>("/system/acquisition"), refetchInterval: 5000 });
  const [editing, setEditing] = useState<Device | "new" | null>(null);
  const [eventsFor, setEventsFor] = useState<Device | null>(null);
  const events = useQuery({ queryKey: ["events", eventsFor?.id], enabled: !!eventsFor, queryFn: () => api<{ level: string; message: string; at: string }[]>(`/devices/${eventsFor!.id}/events`) });
  const liveEvents = useLive((s) => s.deviceEvents);
  const remove = useMutation({ mutationFn: (d: Device) => del(`/devices/${d.id}`), onSuccess: () => { toast("Device removed", "success"); void qc.invalidateQueries({ queryKey: ["devices"] }); } });
  const map = useMutation({ mutationFn: ({ sensor, device }: { sensor: number; device: number }) => put(`/sensors/${sensor}/device/${device}`, {}), onSuccess: () => void qc.invalidateQueries({ queryKey: ["sensors"] }) });

  return (
    <>
      <PageHeader title="IoT Device Management" subtitle="Capability-based registry: any controller can carry any sensor. Unregistered devices are ignored by the server." icon={Cpu}
        actions={manage && <Button variant="primary" icon={Plus} onClick={() => setEditing("new")}>Register device</Button>} />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="MQTT wireless acquisition" icon={Plug}>
          <p className="text-sm">
            Broker: {acq.data?.mqtt.configured ? (acq.data.mqtt.connected ? <Badge tone="success">connected</Badge> : <Badge tone="danger">not connected</Badge>) : <Badge>not configured (set AIOTA_MQTT_HOST)</Badge>}
          </p>
          <p className="mt-2 text-xs text-mute">Messages accepted {acq.data?.accepted ?? 0} · rejected (invalid or unregistered) {acq.data?.rejected ?? 0}</p>
          <p className="mt-2 text-xs text-mute">Topics: aiota/healthlab/v1/devices/&lt;device_id&gt;/telemetry | waveform | status | events | config</p>
        </Card>
        {manage ? <SerialPanel acq={acq.data} /> : <Card title="Direct USB serial">Requires a technician or administrator.</Card>}
      </div>
      <Card title={`Registered devices (${devices.data?.length ?? 0})`} className="mb-4">
        {devices.isLoading ? <Loading /> : devices.data?.length ? (
          <Table head={["Device", "Status", "Controller", "Capabilities", "Firmware", "Link", "Packets", "Last heartbeat", ""]}>
            {devices.data.map((d) => (
              <tr key={d.id}>
                <td className="px-3 py-2"><p className="font-medium">{d.name}</p><p className="font-mono text-xs text-mute">{d.device_uid}{d.group_name && ` · ${d.group_name}`}</p></td>
                <td className="px-3 py-2">{d.online ? <Badge tone="success">online</Badge> : <Badge>offline</Badge>}</td>
                <td className="px-3 py-2">{d.controller}<p className="text-xs text-mute">{d.hardware_revision}</p></td>
                <td className="px-3 py-2 text-xs">{d.capabilities.join(", ") || "—"}</td>
                <td className="px-3 py-2 font-mono text-xs">{d.firmware_version || "unknown"}</td>
                <td className="px-3 py-2 text-xs">{d.connection}{d.ip_address && <p className="text-mute">{d.ip_address}</p>}{d.rssi !== null && <p className="text-mute">RSSI {d.rssi} dBm</p>}{d.battery !== null && <p className="text-mute">Battery {d.battery}%</p>}{d.uptime_s !== null && <p className="text-mute">Up {Math.round(d.uptime_s / 60)} min</p>}</td>
                <td className="px-3 py-2 text-xs">{d.packets_received} rx<p className={d.packets_lost ? "text-warn" : "text-mute"}>{d.packets_lost} lost{d.packets_received ? ` (${((100 * d.packets_lost) / (d.packets_received + d.packets_lost)).toFixed(1)}%)` : ""}</p></td>
                <td className="px-3 py-2 text-xs">{d.last_heartbeat ? new Date(d.last_heartbeat).toLocaleString() : "never"}</td>
                <td className="px-3 py-2">
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => setEventsFor(d)}>Log</Button>
                    {manage && <Button size="sm" variant="ghost" onClick={() => setEditing(d)}>Edit</Button>}
                    {manage && <Button size="icon" variant="ghost" aria-label={`Remove ${d.name}`} onClick={() => window.confirm(`Remove ${d.name} (${d.device_uid})? Its data will no longer be accepted.`) && remove.mutate(d)}><Trash2 className="size-4" /></Button>}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty icon={Cpu} title="No devices registered">Register a device ID before it can send data. Up to 14 ATmega2560 and 12 ESP32 boards are supported; none need to be connected.</Empty>}
      </Card>
      <Card title="Sensor inventory" className="mb-4">
        <Table head={["Sensor", "SKU", "Type", "Qty", "Mapped to device", "Status"]}>
          {sensors.data?.map((s) => (
            <tr key={s.id}>
              <td className="px-3 py-2">{s.name}</td>
              <td className="px-3 py-2 font-mono text-xs">{s.sku}</td>
              <td className="px-3 py-2">{s.type}</td>
              <td className="px-3 py-2">{s.quantity}</td>
              <td className="px-3 py-2">
                {manage ? (
                  <Select className="min-h-9 max-w-48" value={s.device_id ?? 0} onChange={(e) => map.mutate({ sensor: s.id, device: Number(e.target.value) })} aria-label={`Device for ${s.name}`}>
                    <option value={0}>— not mapped —</option>
                    {devices.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </Select>
                ) : devices.data?.find((d) => d.id === s.device_id)?.name ?? "—"}
              </td>
              <td className="px-3 py-2">{s.status === "connected" ? <Badge tone="success">connected</Badge> : <Badge>not connected</Badge>}</td>
            </tr>
          ))}
        </Table>
      </Card>
      {liveEvents.length > 0 && (
        <Card title="Live device events">
          <ul className="space-y-1 font-mono text-xs">{liveEvents.map((e, i) => <li key={i}><span className="text-mute">{new Date(e.at).toLocaleTimeString()}</span> [{e.level}] {e.device_id}: {e.message}</li>)}</ul>
        </Card>
      )}
      <Card title="Firmware and OTA" className="mt-4">
        <p className="text-sm text-mute">Firmware versions are reported by each device and shown above. Over-the-air updates are not enabled in this release; flash boards over USB with PlatformIO (see Documentation → Firmware). An OTA design for ESP32 with signed images and rollback is documented as future work.</p>
      </Card>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "Register device" : "Edit device"}>
        {editing && <DeviceForm device={editing === "new" ? undefined : editing} onDone={() => setEditing(null)} />}
      </Modal>
      <Modal open={!!eventsFor} onClose={() => setEventsFor(null)} title={`Event log — ${eventsFor?.name ?? ""}`}>
        {events.data?.length ? <ul className="space-y-1 font-mono text-xs">{events.data.map((e, i) => <li key={i}><span className="text-mute">{new Date(e.at).toLocaleString()}</span> [{e.level}] {e.message}</li>)}</ul> : <p className="text-sm text-mute">No events recorded.</p>}
      </Modal>
    </>
  );
}
