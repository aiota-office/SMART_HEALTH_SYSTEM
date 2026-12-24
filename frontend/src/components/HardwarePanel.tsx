import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plug, PlugZap, RefreshCw, Unplug, Usb } from "lucide-react";
import { useEffect, useState } from "react";
import { api, post } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { useLive, type HardwareStatus } from "../stores/live";
import { toast } from "../stores/toast";
import { Badge, Button, Card, Note, Select } from "./ui";

interface Port { port: string; description: string; manufacturer: string; likely_arduino: boolean }
const BAUDS = [9600, 19200, 38400, 57600, 115200, 230400];

export function hardwareBadge(hw: HardwareStatus | null) {
  if (!hw || hw.state === "disconnected") return <Badge tone="neutral">Disconnected</Badge>;
  if (hw.state === "reconnecting") return <Badge tone="warn">Reconnecting…</Badge>;
  if (hw.stale) return <Badge tone="warn">Connected · no fresh data</Badge>;
  return <Badge tone={hw.mode === "simulation" ? "sim" : "success"}>{hw.mode === "simulation" ? "Connected · mock device" : "Connected · receiving"}</Badge>;
}

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString() : "—");

/** Serial port selection, connect/disconnect and link statistics. */
export function HardwarePanel({ compact }: { compact?: boolean }) {
  const user = useAuth((s) => s.user);
  const allowed = can(user, "hardware.connect");
  const qc = useQueryClient();
  const live = useLive((s) => s.hardware);
  const polled = useQuery({ queryKey: ["hardware-status"], queryFn: () => api<HardwareStatus>("/hardware/status"), refetchInterval: 3000 });
  const hw = live ?? polled.data ?? null;
  const ports = useQuery({ queryKey: ["hardware-ports"], enabled: allowed, queryFn: () => api<Port[]>("/hardware/ports") });
  const [port, setPort] = useState("");
  const [baud, setBaud] = useState(115200);

  useEffect(() => {
    if (!port && ports.data?.length) setPort((ports.data.find((p) => p.likely_arduino) ?? ports.data[0]).port);
  }, [ports.data, port]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["hardware-status"] });
    void qc.invalidateQueries({ queryKey: ["hardware-raw"] });
  };
  const connect = useMutation({
    mutationFn: () => post<HardwareStatus>("/hardware/connect", { port, baud }),
    onSuccess: (s) => { useLive.setState({ hardware: s }); toast(`Connected to ${s.port} at ${s.baud} bps`, "success"); refresh(); },
  });
  const disconnect = useMutation({
    mutationFn: () => post<HardwareStatus>("/hardware/disconnect"),
    onSuccess: (s) => { useLive.setState({ hardware: s }); refresh(); },
  });
  const connected = !!hw && hw.state !== "disconnected";

  return (
    <Card title={`Hardware connection (${hw?.link === "bluetooth" ? "Bluetooth" : hw?.link === "mock" ? "mock" : "USB"} serial)`} icon={Usb} actions={hardwareBadge(hw)}>
      {allowed ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-48 flex-1 text-xs text-mute">COM port
            <Select value={port} onChange={(e) => setPort(e.target.value)} disabled={connected}>
              {!ports.data?.length && <option value="">No serial ports found</option>}
              {ports.data?.map((p) => <option key={p.port} value={p.port}>{p.port} — {p.description}{p.likely_arduino ? " (Arduino)" : ""}</option>)}
            </Select>
          </label>
          <label className="w-32 text-xs text-mute">Baud rate
            <Select value={baud} onChange={(e) => setBaud(Number(e.target.value))} disabled={connected}>
              {BAUDS.map((b) => <option key={b} value={b}>{b}</option>)}
            </Select>
          </label>
          <Button size="icon" aria-label="Refresh ports" title="Refresh ports" onClick={() => ports.refetch()} disabled={connected}><RefreshCw className="size-4" /></Button>
          {connected ? (
            <Button variant="danger" icon={Unplug} loading={disconnect.isPending} onClick={() => disconnect.mutate()}>Disconnect</Button>
          ) : (
            <Button variant="primary" icon={Plug} loading={connect.isPending} disabled={!port} onClick={() => connect.mutate()}>Connect</Button>
          )}
        </div>
      ) : (
        <p className="text-sm text-mute">Your role can view the link status but not connect devices.</p>
      )}
      <dl className={`mt-3 grid gap-x-4 gap-y-1.5 text-sm ${compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"}`}>
        <dt className="text-mute">Port</dt><dd>{hw?.port ? `${hw.port} @ ${hw.baud}` : "—"}</dd>
        <dt className="text-mute">Sensor</dt><dd>{hw?.sensor ?? (connected ? "waiting for first reading" : "—")}</dd>
        <dt className="text-mute">Last received</dt><dd>{time(hw?.last_received_at ?? null)}</dd>
        <dt className="text-mute">Last valid reading</dt><dd>{time(hw?.last_reading_at ?? null)}{hw?.seconds_since_reading != null && ` (${hw.seconds_since_reading} s ago)`}</dd>
        <dt className="text-mute">Messages</dt><dd>{hw?.lines ?? 0}</dd>
        <dt className="text-mute">Valid readings</dt><dd>{hw?.readings ?? 0}</dd>
        <dt className="text-mute">Communication errors</dt><dd className={hw?.errors ? "text-warn" : ""}>{hw?.errors ?? 0}</dd>
        <dt className="text-mute">Text lines / reconnects</dt><dd>{hw?.text_lines ?? 0} / {hw?.reconnects ?? 0}</dd>
      </dl>
      {hw?.error && hw.state !== "connected" && <p className="mt-2 text-xs text-danger">{hw.error}</p>}
      {hw?.mode === "simulation" && connected && <div className="mt-2"><Note tone="sim">The MOCK port is a software test device. Its readings are labelled simulation.</Note></div>}
      {hw?.state === "reconnecting" && <p className="mt-2 flex items-center gap-1 text-xs text-warn"><PlugZap className="size-4" />Link lost — retrying every 2 s. No substitute data is shown meanwhile.</p>}
    </Card>
  );
}
