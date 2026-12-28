import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bluetooth, FlaskConical, Plug, PlugZap, RefreshCw, Unplug, Usb, Wifi } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, post } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { live as liveControl, useLive, type HardwareStatus } from "../stores/live";
import { toast } from "../stores/toast";
import { Badge, Button, Card, Input, Note, Select, Tabs } from "./ui";

type Kind = "usb" | "bluetooth-outgoing" | "bluetooth-incoming" | "mock" | "other";
interface Port { port: string; description: string; label: string; kind: Kind; board_name: string | null; recommended: boolean }
type Link = "usb" | "bluetooth" | "wifi" | "test";

const BAUDS = [9600, 19200, 38400, 57600, 115200, 230400];
const WIFI_HOST = /^[A-Za-z0-9.-]{1,253}$/;
const LAST_PORT = "aiota-last-port";
/** Ports of this app itself, which people sometimes type instead of the board's port (3333). */
const APP_PORTS: Record<number, string> = { 5173: "the app's web page", 8000: "the app's server", 1883: "the MQTT broker" };

export function hardwareBadge(hw: HardwareStatus | null) {
  if (!hw || hw.state === "disconnected") return <Badge tone="neutral">Disconnected</Badge>;
  if (hw.state === "reconnecting") return <Badge tone="warn">Reconnecting…</Badge>;
  if (hw.stale) return <Badge tone="warn">Connected · no fresh data</Badge>;
  return <Badge tone={hw.mode === "simulation" ? "sim" : "success"}>{hw.mode === "simulation" ? "Connected · mock device" : "Connected · receiving"}</Badge>;
}

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString() : "—");
const LINK_NAME: Record<string, string> = { usb: "USB", bluetooth: "Bluetooth", wifi: "Wi-Fi", mock: "test device" };

/** Serial connection over USB, Bluetooth (outgoing COM port) or Wi-Fi (TCP), plus link statistics. */
export function HardwarePanel({ compact }: { compact?: boolean }) {
  const user = useAuth((s) => s.user);
  const allowed = can(user, "hardware.connect");
  const qc = useQueryClient();
  const live = useLive((s) => s.hardware);
  const polled = useQuery({ queryKey: ["hardware-status"], queryFn: () => api<HardwareStatus>("/hardware/status"), refetchInterval: 3000 });
  const hw = live ?? polled.data ?? null;
  const ports = useQuery({ queryKey: ["hardware-ports"], enabled: allowed, queryFn: () => api<Port[]>("/hardware/ports") });
  const groups = useMemo(() => {
    const all = ports.data ?? [];
    return {
      usb: all.filter((p) => p.kind === "usb" || p.kind === "other"),
      btOut: all.filter((p) => p.kind === "bluetooth-outgoing"),
      btIn: all.filter((p) => p.kind === "bluetooth-incoming"),
      test: all.filter((p) => p.kind === "mock"),
    };
  }, [ports.data]);

  const [link, setLink] = useState<Link | null>(null);
  const [port, setPort] = useState("");
  const [baud, setBaud] = useState(115200);
  const [host, setHost] = useState(() => localStorage.getItem("aiota-wifi-host") ?? "");
  const [tcpPort, setTcpPort] = useState(() => localStorage.getItem("aiota-wifi-port") ?? "3333");

  // Default tab: USB if a USB serial chip is present, else the first Bluetooth board.
  useEffect(() => {
    if (link || !ports.data) return;
    setLink(groups.usb.some((p) => p.recommended) ? "usb" : groups.btOut.length ? "bluetooth" : "usb");
  }, [ports.data, groups, link]);
  const choices = link === "bluetooth" ? groups.btOut : link === "test" ? groups.test : groups.usb;
  useEffect(() => {
    if (link === "wifi") return;
    if (choices.some((p) => p.port === port)) return;
    // Prefer the port that worked last time, then the first recommended one.
    const last = localStorage.getItem(LAST_PORT);
    setPort((choices.find((p) => p.port === last) ?? choices.find((p) => p.recommended) ?? choices[0])?.port ?? "");
  }, [link, choices, port]);

  const announced = hw?.wifi_address?.replace("tcp://", "") ?? null;
  const target = link === "wifi" ? `tcp://${host.trim()}:${tcpPort.trim()}` : port;
  const wifiValid = WIFI_HOST.test(host.trim()) && /^\d{2,5}$/.test(tcpPort.trim()) && Number(tcpPort) <= 65535;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["hardware-status"] });
    void qc.invalidateQueries({ queryKey: ["hardware-raw"] });
  };
  const connect = useMutation({
    mutationFn: () => post<HardwareStatus>("/hardware/connect", { port: target, baud }),
    onSuccess: (s) => {
      if (link === "wifi") {
        localStorage.setItem("aiota-wifi-host", host.trim());
        localStorage.setItem("aiota-wifi-port", tcpPort.trim());
      } else {
        localStorage.setItem(LAST_PORT, port);
      }
      useLive.setState({ hardware: s });
      // Board readings are only drawn in Hardware mode, so switch to it once the user has connected a board.
      const switched = useLive.getState().mode === "simulation";
      if (switched) liveControl.setMode("hardware");
      toast(`Connected to ${s.port?.replace("tcp://", "Wi-Fi ")}${switched ? " — switched to Hardware mode" : ""}`, "success");
      refresh();
    },
  });
  const disconnect = useMutation({
    mutationFn: () => post<HardwareStatus>("/hardware/disconnect"),
    onSuccess: (s) => { useLive.setState({ hardware: s }); refresh(); },
  });
  const connected = !!hw && hw.state !== "disconnected";
  const tabs: { value: Link; label: string }[] = [
    { value: "usb", label: `USB (${groups.usb.length})` },
    { value: "bluetooth", label: `Bluetooth (${groups.btOut.length})` },
    { value: "wifi", label: "Wi-Fi" },
    ...(groups.test.length ? [{ value: "test" as Link, label: "Test" }] : []),
  ];
  const icon = hw?.link === "bluetooth" ? Bluetooth : hw?.link === "wifi" ? Wifi : hw?.link === "mock" ? FlaskConical : Usb;

  return (
    <Card title={`Hardware connection${connected && hw?.link ? ` · ${LINK_NAME[hw.link] ?? hw.link}` : ""}`} icon={icon} actions={hardwareBadge(hw)}>
      {!allowed ? (
        <p className="text-sm text-mute">Your role can view the link status but not connect devices.</p>
      ) : connected ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Connected to <b className="font-mono">{hw?.port?.replace("tcp://", "")}</b>{hw?.link !== "wifi" && hw?.baud ? ` at ${hw.baud} bps` : ""}</span>
          <Button className="ml-auto" variant="danger" icon={Unplug} loading={disconnect.isPending} onClick={() => disconnect.mutate()}>Disconnect</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <Tabs value={link ?? "usb"} onChange={setLink} items={tabs} />
          {link === "wifi" ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-40 flex-1 text-xs text-mute">Board IP address or name
                  <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.57 or sh-ecg-001.local" aria-label="Board IP address" />
                </label>
                <label className="w-24 text-xs text-mute">Port
                  <Input value={tcpPort} onChange={(e) => setTcpPort(e.target.value)} inputMode="numeric" aria-label="TCP port" />
                </label>
              </div>
              {announced && (
                <Note>A board announced its Wi-Fi address <b className="font-mono">{announced}</b>.{" "}
                  <button className="text-accent underline" onClick={() => { const [h, p] = announced.split(":"); setHost(h); setTcpPort(p); }}>Use it</button>
                </Note>
              )}
              {APP_PORTS[Number(tcpPort)] && (
                <Note tone="warn">Port {tcpPort} is {APP_PORTS[Number(tcpPort)]}, not a board. Boards on Wi-Fi use port <b>3333</b>.</Note>
              )}
              <p className="text-xs text-mute">Enter the <b className="text-ink">board's</b> IP address — not this computer's — and port 3333. The board needs the firmware with <code className="font-mono">wifi_secrets.h</code> (see the docs); connect it once over USB and it reports the address it got.</p>
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-48 flex-1 text-xs text-mute">{link === "bluetooth" ? "Bluetooth outgoing COM port" : "COM port"}
                <Select value={port} onChange={(e) => setPort(e.target.value)}>
                  {!choices.length && <option value="">{link === "bluetooth" ? "No paired board found" : "No USB serial port found"}</option>}
                  {choices.map((p) => <option key={p.port} value={p.port}>{p.label}</option>)}
                </Select>
              </label>
              <label className="w-28 text-xs text-mute">Baud rate
                <Select value={baud} onChange={(e) => setBaud(Number(e.target.value))}>
                  {BAUDS.map((b) => <option key={b} value={b}>{b}</option>)}
                </Select>
              </label>
              <Button size="icon" aria-label="Refresh ports" title="Refresh ports" onClick={() => ports.refetch()}><RefreshCw className={`size-4 ${ports.isFetching ? "animate-spin" : ""}`} /></Button>
            </div>
          )}
          {link === "bluetooth" && (
            <div className="rounded-xl border border-line p-2.5 text-xs text-mute">
              <p>Windows gives every paired board two COM ports. Use the <b className="text-ink">outgoing</b> one (listed above with the board's name) — the same one your plot scripts use.</p>
              {groups.btIn.length > 0 && <p className="mt-1">Incoming, not used: {groups.btIn.map((p) => p.port).join(", ")} (the PC waits there for a board to call it; the firmware never does).</p>}
              <p className="mt-1">A board that is switched off or out of range will fail to open after a few seconds.</p>
            </div>
          )}
          {link === "usb" && <p className="text-xs text-mute">Close the Arduino IDE Serial Monitor (or any plot script) first — only one program can open a COM port.</p>}
          <Button variant="primary" icon={Plug} className="w-full" loading={connect.isPending}
            disabled={link === "wifi" ? !wifiValid : !port} onClick={() => connect.mutate()}>
            {connect.isPending && link === "bluetooth" ? "Opening Bluetooth link…" : `Connect${link === "wifi" ? " over Wi-Fi" : ""}`}
          </Button>
        </div>
      )}
      <dl className={`mt-3 grid gap-x-4 gap-y-1.5 text-sm ${compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"}`}>
        <dt className="text-mute">Link</dt><dd>{connected && hw?.link ? LINK_NAME[hw.link] ?? hw.link : "—"}</dd>
        <dt className="text-mute">Sensor</dt><dd>{hw?.sensor ?? (connected ? "waiting for the board" : "—")}</dd>
        <dt className="text-mute">Last received</dt><dd>{time(hw?.last_received_at ?? null)}</dd>
        <dt className="text-mute">Last valid reading</dt><dd>{time(hw?.last_reading_at ?? null)}{hw?.seconds_since_reading != null && ` (${hw.seconds_since_reading} s ago)`}</dd>
        <dt className="text-mute">Messages</dt><dd>{hw?.lines ?? 0}</dd>
        <dt className="text-mute">Valid readings</dt><dd>{hw?.readings ?? 0}</dd>
        <dt className="text-mute">Communication errors</dt><dd className={hw?.errors ? "text-warn" : ""}>{hw?.errors ?? 0}</dd>
        <dt className="text-mute">Text lines / reconnects</dt><dd>{hw?.text_lines ?? 0} / {hw?.reconnects ?? 0}</dd>
      </dl>
      {connect.error && <p className="mt-2 text-xs text-danger">{(connect.error as Error).message}</p>}
      {hw?.error && hw.state !== "connected" && <p className="mt-2 text-xs text-danger">{hw.error}</p>}
      {hw?.mode === "simulation" && connected && <div className="mt-2"><Note tone="sim">This is a software test device. Its readings are labelled simulation.</Note></div>}
      {hw?.state === "reconnecting" && <p className="mt-2 flex items-center gap-1 text-xs text-warn"><PlugZap className="size-4" />Link lost — retrying every 2 s. No substitute data is shown meanwhile.</p>}
    </Card>
  );
}
