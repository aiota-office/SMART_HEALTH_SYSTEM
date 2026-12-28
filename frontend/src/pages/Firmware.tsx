import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Cpu, HardDriveUpload, Plug, RefreshCw, ShieldAlert, Usb, Wifi, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, Card, cn, Empty, ErrorNote, Input, Label, Loading, Note, PageHeader, Select } from "../components/ui";
import { api, post } from "../services/api";
import { live, useLive, type HardwareStatus } from "../stores/live";
import { toast } from "../stores/toast";

interface Image { id: string; device_id: string; sketch: string; chip: string; board: string; description: string; size: number; sha256: string; available: boolean }
interface Images { images: Image[]; built_at: string | null; source_revision: string | null; toolchain: Record<string, string> | null }
interface Port { port: string; label: string; kind: string; recommended: boolean }
interface Job { id: string; image: string; device_id: string; port: string; chip: string; state: "starting" | "writing" | "done" | "failed"; progress: number; error: string | null; log: string[] }

const running = (j: Job | null | undefined) => !!j && (j.state === "starting" || j.state === "writing");
/** Where a board's readings are shown once it is connected. */
const labFor = (deviceId: string) => (deviceId.startsWith("SH-TEMP-") ? "/lab/temperature" : "/lab/biosignals");

/** Upload one of the bundled firmware images to a new ESP32 board over USB, then set up its Wi-Fi. */
export default function Firmware() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const images = useQuery({ queryKey: ["firmware-images"], queryFn: () => api<Images>("/firmware/images") });
  const ports = useQuery({ queryKey: ["hardware-ports"], queryFn: () => api<Port[]>("/hardware/ports") });
  const job = useQuery({
    queryKey: ["firmware-job"], queryFn: () => api<Job | null>("/firmware/job"),
    refetchInterval: (q) => (running(q.state.data) ? 600 : false),
  });
  const usbPorts = useMemo(() => (ports.data ?? []).filter((p) => p.kind === "usb"), [ports.data]);
  const [image, setImage] = useState("");
  const [port, setPort] = useState("");
  useEffect(() => {
    if (!usbPorts.some((p) => p.port === port)) setPort((usbPorts.find((p) => p.recommended) ?? usbPorts[0])?.port ?? "");
  }, [usbPorts, port]);

  const flash = useMutation({
    mutationFn: () => post<Job>("/firmware/flash", { image, port }),
    onSuccess: (j) => qc.setQueryData(["firmware-job"], j),
  });
  const connect = useMutation({
    mutationFn: (p: string) => post<HardwareStatus>("/hardware/connect", { port: p, baud: 115200 }),
    onSuccess: (s, p) => {
      useLive.setState({ hardware: s });
      if (useLive.getState().mode === "simulation") live.setMode("hardware");
      localStorage.setItem("aiota-last-port", p);
      toast(`Connected to ${p}`, "success");
    },
  });
  const j = job.data;
  const busy = running(j);
  const selected = images.data?.images.find((i) => i.id === image);

  return (
    <div>
      <PageHeader
        title="Firmware Upload"
        subtitle="Put the SMART HEALTH program on a new ESP32 board from here: plug it in by USB, choose its sensor and port, and upload. No Arduino IDE needed."
        icon={HardDriveUpload}
      />
      <div className="mb-4 space-y-2">
        <Note tone="warn">
          <ShieldAlert className="mr-1 inline size-4" />
          Uploading replaces the program on the board. Disconnect any electrodes first. Firmware can only be uploaded over a
          USB cable — Bluetooth and Wi-Fi cannot reprogram a board. Close the Arduino IDE Serial Monitor and plot scripts.
        </Note>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <div className="space-y-4">
          <Card title="1. Choose the board's sensor" icon={Cpu}>
            {images.isLoading ? <Loading rows={3} /> : images.error ? <ErrorNote error={images.error} /> : !images.data?.images.length ? (
              <Empty title="No firmware images">Build them with <code className="font-mono">python scripts/build_firmware.py</code> (see docs/hardware/firmware-upload.md).</Empty>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Firmware image">
                {images.data.images.map((i) => (
                  <button key={i.id} role="radio" aria-checked={image === i.id} disabled={!i.available || busy} onClick={() => setImage(i.id)}
                    className={cn("rounded-xl border p-3 text-left transition-colors disabled:opacity-50",
                      image === i.id ? "border-accent bg-accent/5 ring-2 ring-accent/15" : "border-line hover:bg-hover")}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-ink">{i.device_id}</span>
                      <Badge tone={i.available ? "neutral" : "danger"}>{i.available ? i.chip.toUpperCase() : "checksum mismatch"}</Badge>
                    </span>
                    <span className="mt-1 block text-xs text-mute">{i.description}</span>
                    <span className="mt-1 block text-[11px] text-mute">{(i.size / 1048576).toFixed(2)} MB · sketch {i.sketch}</span>
                  </button>
                ))}
              </div>
            )}
            {images.data?.built_at && (
              <p className="mt-3 text-xs text-mute">Images built {new Date(images.data.built_at).toLocaleString()} from revision {images.data.source_revision}
                {images.data.toolchain ? ` with ${Object.values(images.data.toolchain).join(", Arduino-ESP32 ")}` : ""}.</p>
            )}
          </Card>

          <Card title="2. Choose its USB port" icon={Usb}
            actions={<Button size="sm" icon={RefreshCw} onClick={() => ports.refetch()} loading={ports.isFetching}>Refresh</Button>}>
            <Label>USB serial port
              <Select value={port} onChange={(e) => setPort(e.target.value)} disabled={busy}>
                {!usbPorts.length && <option value="">No USB serial port found — plug the board in</option>}
                {usbPorts.map((p) => <option key={p.port} value={p.port}>{p.label}</option>)}
              </Select>
            </Label>
            <p className="mt-2 text-xs text-mute">The radar kit (XIAO ESP32-C6) appears as a USB port of its own. If an upload cannot connect, hold the board's BOOT button while it starts.</p>
          </Card>

          <Card title="3. Upload" icon={HardDriveUpload}>
            <Button variant="primary" icon={HardDriveUpload} className="w-full" disabled={!selected || !port || busy} loading={flash.isPending}
              onClick={() => flash.mutate()}>
              {selected && port ? `Upload ${selected.device_id} firmware to ${port}` : "Choose a sensor and a port"}
            </Button>
            <ErrorNote error={flash.error} />
            {j && (
              <div className="mt-4 space-y-3">
                <div className="flex items-center gap-2 text-sm">
                  {j.state === "done" ? <CheckCircle2 className="size-5 text-emerald" /> : j.state === "failed" ? <XCircle className="size-5 text-danger" /> : <RefreshCw className="size-4 animate-spin text-accent" />}
                  <span className="font-medium">{j.device_id} → {j.port}</span>
                  <Badge tone={j.state === "done" ? "success" : j.state === "failed" ? "danger" : "accent"}>{j.state}</Badge>
                  <span className="ml-auto font-mono text-xs text-mute">{j.progress.toFixed(0)} %</span>
                </div>
                <div className="h-2 rounded-full bg-line" role="progressbar" aria-valuenow={j.progress} aria-valuemin={0} aria-valuemax={100}>
                  <div className={cn("h-2 rounded-full transition-all", j.state === "failed" ? "bg-danger" : j.state === "done" ? "bg-emerald" : "bg-accent")} style={{ width: `${j.progress}%` }} />
                </div>
                {j.error && <p className="text-sm text-danger">{j.error}</p>}
                <pre className="max-h-56 overflow-auto rounded-xl border border-line bg-code p-3 font-mono text-[11px] leading-5 text-ink">{j.log.join("\n")}</pre>
                {j.state === "done" && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" icon={Plug} loading={connect.isPending} onClick={() => connect.mutate(j.port)}>Connect to {j.port}</Button>
                    <Button onClick={() => navigate(labFor(j.device_id))}>Open its lab page</Button>
                  </div>
                )}
                <ErrorNote error={connect.error} />
              </div>
            )}
          </Card>
        </div>
        <WifiSetup />
      </div>
    </div>
  );
}

function WifiSetup() {
  const hw = useLive((s) => s.hardware) as HardwareStatus | null;
  const polled = useQuery({ queryKey: ["hardware-status"], queryFn: () => api<HardwareStatus>("/hardware/status"), refetchInterval: 3000 });
  const status = hw ?? polled.data ?? null;
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const usb = status?.state === "connected" && status.link === "usb";
  const send = useMutation({
    mutationFn: (body: Record<string, string>) => post<HardwareStatus>("/hardware/wifi", body),
    onSuccess: (s, body) => {
      useLive.setState({ hardware: s });
      if (body.action === "set") {
        setPassword("");
        toast("Wi-Fi network sent to the board", "success");
      }
    },
  });
  const w = status?.wifi_status;
  return (
    <div className="space-y-4">
      <Card title="Wi-Fi setup (optional)" icon={Wifi}>
        <p className="text-sm text-mute">
          After uploading, a board can also stream over your lab Wi-Fi. Connect it by USB, enter the network here and press Save:
          the board stores it in its own memory and reports the address it gets. The password is sent only to the board and is not saved by this server.
        </p>
        {!usb ? (
          <Note>Connect the board by USB first: press "Connect" after the upload, or use the USB tab in the Biosignal Lab.</Note>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="rounded-xl border border-line bg-bg-2 p-3 text-sm">
              <p className="font-medium">{status?.remote_device_id ?? status?.port} on {status?.port}</p>
              {w ? (
                <p className="mt-1 text-mute">
                  {w.configured ? <>Network <b className="text-ink">{w.ssid}</b> · {w.connected ? <span className="text-emerald">connected, {w.ip}:{w.port}</span> : "not connected yet"}</> : "No Wi-Fi network stored"}
                </p>
              ) : <p className="mt-1 text-mute">Press Check to read the board's Wi-Fi state.</p>}
            </div>
            <Label>Network name (SSID)<Input value={ssid} maxLength={32} onChange={(e) => setSsid(e.target.value)} autoComplete="off" /></Label>
            <Label hint="8–63 characters, or empty for an open network">Password<Input type="password" value={password} maxLength={63} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Label>
            <Label hint="Optional. Must match AIOTA_WIFI_TOKEN on the server.">Access token<Input value={token} maxLength={48} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></Label>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={Wifi} disabled={!ssid} loading={send.isPending && send.variables?.action === "set"} onClick={() => send.mutate({ action: "set", ssid, password, token })}>Save to board</Button>
              <Button onClick={() => send.mutate({ action: "status" })} loading={send.isPending && send.variables?.action === "status"}>Check</Button>
              <Button variant="ghost" onClick={() => send.mutate({ action: "clear" })}>Forget network</Button>
            </div>
            <ErrorNote error={send.error} />
            {status?.wifi_address && <Note>The board is on Wi-Fi at <b className="font-mono">{status.wifi_address.replace("tcp://", "")}</b>. Use that address on the Wi-Fi tab of the connection card.</Note>}
          </div>
        )}
      </Card>
    </div>
  );
}
