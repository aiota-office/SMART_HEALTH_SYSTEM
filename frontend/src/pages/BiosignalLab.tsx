import { useMutation } from "@tanstack/react-query";
import { Activity, Bluetooth, Maximize, Minimize, Play, ShieldAlert, Square, Info } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Waveform } from "../charts/Waveform";
import { HardwarePanel } from "../components/HardwarePanel";
import { ModeBadge, ModeSwitch, RecordingControls, useNow } from "../components/live";
import { RawSerialViewer } from "../components/RawSerialViewer";
import { Badge, Button, Card, Note, PageHeader } from "../components/ui";
import { post } from "../services/api";
import { useLive, type HardwareStatus } from "../stores/live";
import { fmt } from "../utils/measure";

type Board = "DFROBOT_ECG" | "GROVE_EMG" | "GROVE_GSR" | "BIOAMP_EXG" | "SEN0518" | "MR60BHA2";
/** Boards that report values (computed by the sensor module) instead of a raw waveform. */
const VALUE_BOARDS: Partial<Record<Board, [string, string, string][]>> = {
  SEN0518: [["heart_rate_bpm", "Heart rate", "bpm"], ["spo2_pct", "SpO₂", "%"]],
  MR60BHA2: [["breaths_per_min", "Breathing rate", "br/min"], ["heart_rate_bpm", "Heart rate (radar)", "bpm"], ["distance_m", "Distance", "m"]],
};
const EXG_MODES = ["ECG", "EEG", "EMG", "EOG"] as const;
const EXG_RATE: Record<string, number> = { ECG: 500, EEG: 250, EMG: 1000, EOG: 250 };
/** Highest ADC count (of 4095) at or below which the input is treated as sitting at 0 V. */
const FLAT_MAX = 8;

const BOARDS: Record<Board, { label: string; id: string; pin: string; note: string }> = {
  DFROBOT_ECG: { label: "DFRobot SEN0213 ECG", id: "SH-ECG-001", pin: "GPIO34 via 2.2 kΩ / 10 kΩ divider", note: "Raw samples at 250 Hz (100 per line with firmware V2)." },
  GROVE_EMG: { label: "Grove EMG Detector", id: "SH-EMG-001", pin: "GPIO34 (firmware 4.1)", note: "Window statistics every 250 ms; the trace is the AC-RMS activity trend, not the raw EMG." },
  GROVE_GSR: { label: "Grove GSR", id: "SH-GSR-001", pin: "GPIO34", note: "Mean of 50 samples ≈5 times a second. Not converted to microsiemens." },
  BIOAMP_EXG: { label: "BioAmp EXG Pill", id: "SH-EXG-001", pin: "GPIO34 via 2 kΩ / 1 kΩ divider", note: "Choose ECG, EEG, EMG or EOG, then Start." },
  SEN0518: { label: "DFRobot SEN0518 oximeter module", id: "SH-OXI-001", pin: "I2C SDA 21, SCL 22", note: "Heart rate and SpO₂ computed by the module itself, about every 4 s. Not validated." },
  MR60BHA2: { label: "Seeed MR60BHA2 radar (XIAO ESP32-C6)", id: "SH-RESP-001", pin: "Radar UART, USB to the PC", note: "Breathing rate, heart rate and distance as reported by the radar, once a second. Not validated." },
};

const LABELS: Record<string, [string, string?]> = {
  status: ["Signal status"], mode: ["Mode"], sequence: ["Sequence"],
  adc_min: ["ADC minimum", "counts"], adc_max: ["ADC maximum", "counts"], adc_mean: ["ADC mean", "counts"], adc_avg: ["ADC mean", "counts"],
  gsr_adc: ["ADC mean", "counts"], adc_p2p: ["ADC peak-to-peak", "counts"], ac_rms_adc: ["AC RMS", "counts"],
  rail_samples: ["Samples at ADC rail"], zero_samples: ["Zero samples"],
  sampling_hz_nominal: ["Nominal sampling", "Hz"], sample_rate_hz: ["Nominal sampling", "Hz"],
  sampling_hz_observed: ["Observed sampling", "Hz"], window_sampling_hz: ["Window sampling", "Hz"],
  samples: ["Samples per line"], sample_count: ["Samples per line"],
  missed_samples_total: ["Missed samples (total)"], missed_samples_est: ["Missed samples"], queue_drops: ["Queue drops"],
  input_voltage_v: ["ADC input (mean)", "V"], sensor_output_v: ["Sensor output", "V"],
  adc_input_v_last_est: ["ADC input (last, est.)", "V"], sensor_output_v_last_est: ["Sensor output (last, est.)", "V"],
  attenuation_db: ["ADC attenuation", "dB"],
  heart_rate_bpm: ["Heart rate (reported)", "bpm"], spo2_pct: ["SpO₂ (reported)", "%"],
  breaths_per_min: ["Breathing rate (reported)", "br/min"], distance_m: ["Distance", "m"],
};

function flatten(data: Record<string, unknown> | undefined): [string, unknown][] {
  if (!data) return [];
  const out: [string, unknown][] = [];
  for (const [k, v] of Object.entries(data)) {
    if (k === "measurements" && v && typeof v === "object") out.push(...Object.entries(v as Record<string, unknown>));
    else out.push([k, v]);
  }
  return out.filter(([k]) => k in LABELS);
}

function statusTone(s: unknown): "success" | "warn" | "neutral" {
  return s === "RAW_ACQUISITION" || s === "REPORTED" || s === "RATES_RECEIVED" ? "success" : typeof s === "string" ? "warn" : "neutral";
}

function experimentFor(board: Board, mode: string): string {
  if (board === "BIOAMP_EXG") return mode.toLowerCase();
  return ({ DFROBOT_ECG: "ecg", GROVE_EMG: "emg", GROVE_GSR: "gsr", SEN0518: "spo2" } as Partial<Record<Board, string>>)[board] ?? "";
}

function channelFor(board: Board, mode: string): { channel: string; seconds: number } | null {
  if (VALUE_BOARDS[board]) return null;
  if (board === "DFROBOT_ECG") return { channel: "ECG", seconds: 5 };
  if (board === "GROVE_EMG") return { channel: "EMG_RMS", seconds: 30 };
  if (board === "GROVE_GSR") return { channel: "GSR", seconds: 60 };
  return { channel: mode, seconds: mode === "EMG" ? 2 : mode === "ECG" ? 5 : 8 };
}

export default function BiosignalLab() {
  const mode = useLive((s) => s.mode);
  const hw = useLive((s) => s.hardware) as HardwareStatus | null;
  const sensors = useLive((s) => s.sensors);
  const now = useNow(1000);
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const board = (hw?.sensor && hw.sensor in BOARDS ? hw.sensor : null) as Board | null;
  const reading = board ? sensors[board] : undefined;
  const fresh = !!reading && now - reading.at < 5000;
  const [exgMode, setExgMode] = useState<string>("EEG");
  const deviceMode = (reading?.data.mode as string | undefined) ?? (hw?.device_message?.mode as string | undefined);
  useEffect(() => {
    if (deviceMode && (EXG_MODES as readonly string[]).includes(deviceMode)) setExgMode(deviceMode);
  }, [deviceMode]);
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  const send = useMutation({
    mutationFn: (command: string) => post<HardwareStatus>("/hardware/command", { command }),
    onSuccess: (s) => useLive.setState({ hardware: s }),
  });
  const connected = !!hw && hw.state === "connected";
  const allowed = new Set(hw?.commands ?? []);
  const view = board ? channelFor(board, exgMode) : null;
  const usbPort = connected && hw?.link === "usb";

  let banner: React.ReactNode = null;
  if (mode === "simulation") banner = <Note tone="sim">Simulation mode: board readings are not shown. Switch to Hardware to see the connected ESP32.</Note>;
  else if (!connected) banner = <Note tone="warn">Hardware mode, but no board is connected. Connect its COM port below — nothing is shown until real readings arrive.</Note>;
  else if (!board) banner = <Note>Connected. Waiting for the board to identify itself — press STATUS, or reset the board.</Note>;
  else if (!fresh) banner = <Note tone="warn">{BOARDS[board].label} is connected but not streaming. {board === "BIOAMP_EXG" ? "Choose a mode, then press Start." : "Press Start."}</Note>;
  else if (typeof reading?.data.adc_max === "number" && reading.data.adc_max <= FLAT_MAX)
    banner = <Note tone="warn">Data is arriving, but the board's input pin reads about 0 V (highest ADC count {reading.data.adc_max}), so the trace is flat at zero. Check that the sensor is plugged into the board and powered — this is the sensor's output, not a software fault.</Note>;

  return (
    <div ref={box} className={full ? "h-full overflow-y-auto bg-bg p-4" : ""}>
      <PageHeader
        title="Biosignal Lab — ESP32 sensor boards"
        subtitle="Live raw signals from the SMART HEALTH IoT ESP32 boards (ECG, EMG, GSR, BioAmp EXG) over USB or Bluetooth serial at 115200 bps."
        icon={Activity}
        actions={<>
          <ModeBadge large />
          <ModeSwitch />
          <Button icon={full ? Minimize : Maximize} onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.())}>{full ? "Exit full screen" : "Full screen"}</Button>
        </>}
      />
      <div className="mb-4 space-y-2">
        {banner}
        <Note tone="warn">
          <ShieldAlert className="mr-1 inline size-4" />
          {usbPort ? <><b>Connected by USB cable: do not attach electrodes to a person.</b> For body measurements use the board's Bluetooth COM port with the board on isolated battery power and nothing else plugged in, as your firmware notes require.</>
            : <>Body measurements only with the board on isolated battery power and no USB or charger cable connected. Educational raw ADC data — not a medical measurement.</>}
        </Note>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_400px]">
        <div className="space-y-4">
          <Card title={view ? `Live ${view.channel === "EMG_RMS" ? "EMG activity (AC RMS)" : view.channel} — raw ADC counts` : board && VALUE_BOARDS[board] ? `Live values — ${BOARDS[board].label}` : "Live signal"}
            actions={board && <RecordingControls key={`${board}-${exgMode}`} experiment={experimentFor(board, exgMode)} defaultName={`${board === "BIOAMP_EXG" ? `BioAmp ${exgMode}` : BOARDS[board].label} session`} />}>
            {view ? <Waveform channel={view.channel} seconds={view.seconds} height={full ? 360 : 260} /> : board && VALUE_BOARDS[board] ? (
              <div className="grid gap-3 sm:grid-cols-3">
                {VALUE_BOARDS[board]!.map(([key, label, unit]) => {
                  const v = fresh ? reading?.data[key] : undefined;
                  return (
                    <div key={key} className="rounded-xl border border-line bg-bg-2 p-4">
                      <p className="text-xs text-mute">{label}</p>
                      <p className="mt-1 font-mono text-3xl font-semibold text-ink">
                        {typeof v === "number" ? fmt(v, 4) : <span className="text-lg text-mute">unavailable</span>}
                        {typeof v === "number" && <span className="ml-1 text-sm font-normal text-mute">{unit}</span>}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex h-64 items-center justify-center text-sm text-mute">Connect a board to see its signal.</div>
            )}
            <p className="mt-1 text-xs text-mute">
              {board && VALUE_BOARDS[board]
                ? `${BOARDS[board].note} A missing value is shown as unavailable, never as zero.`
                : <>Uncalibrated 12-bit ADC counts (0–4095) as sent by the firmware ("calibration":"UNVALIDATED"). No millivolt or microsiemens values are derived.</>}
              {board === "BIOAMP_EXG" && ` ${exgMode} at ${EXG_RATE[exgMode]} Hz.`}
            </p>
          </Card>
          <Card title="Board-reported values">
            {fresh ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                {flatten(reading!.data).map(([k, v]) => (
                  <div key={k} className="flex flex-col">
                    <span className="text-xs text-mute">{LABELS[k][0]}</span>
                    {k === "status" ? <Badge tone={statusTone(v)}>{String(v).replaceAll("_", " ").toLowerCase()}</Badge>
                      : <span className="font-mono">{v === null || v === undefined ? "— (out of range)" : typeof v === "number" ? fmt(v, 5) : String(v)}{LABELS[k][1] && v != null ? ` ${LABELS[k][1]}` : ""}</span>}
                  </div>
                ))}
              </div>
            ) : <p className="text-sm text-mute">No fresh reading. Values appear here while the board is streaming.</p>}
          </Card>
          <RawSerialViewer />
        </div>
        <div className="space-y-4">
          <HardwarePanel compact />
          <Card title="Board control" icon={Play}>
            {!connected ? <p className="text-sm text-mute">Connect the board's COM port first.</p> : (
              <div className="space-y-3 text-sm">
                <dl className="grid grid-cols-2 gap-y-1">
                  <dt className="text-mute">Board</dt><dd>{board ? BOARDS[board].label : "not identified yet"}</dd>
                  <dt className="text-mute">Device ID</dt><dd className="font-mono">{hw?.remote_device_id ?? "—"}</dd>
                  <dt className="text-mute">Streaming</dt><dd>{hw?.device_running == null ? "unknown" : hw.device_running ? <Badge tone="success">streaming</Badge> : <Badge>idle</Badge>}</dd>
                  <dt className="text-mute">Last device message</dt><dd className="truncate font-mono text-xs" title={JSON.stringify(hw?.device_message ?? {})}>
                    {hw?.device_message ? Object.values(hw.device_message).join(" · ") : "—"}</dd>
                </dl>
                {board === "BIOAMP_EXG" && (
                  <div>
                    <p className="mb-1 text-xs text-mute">1. Choose the mode (stops any running stream)</p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {EXG_MODES.map((m) => (
                        <Button key={m} size="sm" variant={exgMode === m ? "primary" : "secondary"} disabled={send.isPending}
                          onClick={() => { setExgMode(m); send.mutate(m); }}>{m}</Button>
                      ))}
                    </div>
                    <p className="mt-2 mb-1 text-xs text-mute">2. Start streaming</p>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="success" icon={Play} disabled={!allowed.has("START") || send.isPending} onClick={() => send.mutate("START")}>Start</Button>
                  <Button variant="danger" icon={Square} disabled={!allowed.has("STOP") || send.isPending} onClick={() => send.mutate("STOP")}>Stop</Button>
                  {["STATUS", "READ", "HELP"].filter((c) => allowed.has(c)).map((c) => (
                    <Button key={c} size="sm" disabled={send.isPending} onClick={() => send.mutate(c)}>{c}</Button>
                  ))}
                </div>
                {send.error && <p className="text-xs text-danger">{(send.error as Error).message}</p>}
                <p className="text-xs text-mute">Bench-only commands (TEST, LOOP25, DIAG, PIN34/35) are not available here: they need a disconnected sensor.</p>
              </div>
            )}
          </Card>
          <Card title="Boards supported" icon={Info}>
            <ul className="space-y-2 text-sm">
              {(Object.keys(BOARDS) as Board[]).map((b) => (
                <li key={b} className={board === b ? "text-accent" : ""}>
                  <span className="font-medium">{BOARDS[b].label}</span> <span className="font-mono text-xs text-mute">{BOARDS[b].id}</span>
                  <p className="text-xs text-mute">{BOARDS[b].pin}. {BOARDS[b].note}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex gap-1.5 text-xs text-mute"><Bluetooth className="size-4 shrink-0" />Paired boards appear in Windows as "Standard Serial over Bluetooth link" COM ports — choose the <b>outgoing</b> one, as with your plot scripts.</p>
            {board && <div className="mt-2 flex flex-wrap gap-2">
              <Link to={`/experiments/${experimentFor(board, exgMode)}`} className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm">Experiment guide</Link>
              {view && <Link to={`/oscilloscope?channel=${view.channel}`} className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm">Oscilloscope</Link>}
            </div>}
          </Card>
        </div>
      </div>
    </div>
  );
}
