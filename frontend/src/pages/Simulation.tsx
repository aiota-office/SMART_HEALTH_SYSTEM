import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Waveform } from "../charts/Waveform";
import { ModeBadge, PauseButton, RecordingControls } from "../components/live";
import { Button, Card, Input, Note, PageHeader, Slider, Toggle } from "../components/ui";
import { live, useLive } from "../stores/live";
import { CHANNELS } from "./LiveMonitor";

const SLIDERS: { key: string; label: string; min: number; max: number; step: number; unit?: string }[] = [
  { key: "heart_rate", label: "Heart rate", min: 30, max: 220, step: 1, unit: "bpm" },
  { key: "ecg_amplitude_mv", label: "ECG amplitude", min: 0.1, max: 5, step: 0.1, unit: "mV" },
  { key: "breathing_rate", label: "Breathing rate", min: 4, max: 60, step: 1, unit: "br/min" },
  { key: "signal_frequency_hz", label: "EEG dominant frequency", min: 0.5, max: 45, step: 0.5, unit: "Hz" },
  { key: "amplitude", label: "Signal amplitude (EEG/EMG/EOG/PPG)", min: 0, max: 3, step: 0.1, unit: "×" },
  { key: "contraction", label: "EMG contraction level", min: 0, max: 1, step: 0.05 },
  { key: "spo2", label: "SpO₂ setting", min: 70, max: 100, step: 1, unit: "%" },
  { key: "temperature_c", label: "Skin temperature", min: 25, max: 42, step: 0.1, unit: "°C" },
  { key: "gsr_us", label: "GSR baseline", min: 0.5, max: 30, step: 0.5, unit: "µS" },
  { key: "systolic", label: "NIBP systolic", min: 70, max: 220, step: 1, unit: "mmHg" },
  { key: "diastolic", label: "NIBP diastolic", min: 40, max: 130, step: 1, unit: "mmHg" },
  { key: "dust_ugm3", label: "Dust concentration", min: 0, max: 500, step: 5, unit: "µg/m³" },
];

const ARTIFACTS: { key: string; label: string; min: number; max: number; step: number }[] = [
  { key: "noise", label: "Random noise", min: 0, max: 1, step: 0.01 },
  { key: "baseline_drift", label: "Baseline drift", min: 0, max: 1, step: 0.05 },
  { key: "motion_artifact", label: "Motion artifacts", min: 0, max: 1, step: 0.05 },
  { key: "interference", label: "Mains interference", min: 0, max: 3, step: 0.1 },
  { key: "clip_level", label: "Signal clipping", min: 0, max: 0.9, step: 0.05 },
  { key: "packet_loss", label: "Packet loss", min: 0, max: 0.9, step: 0.05 },
];

export default function Simulation() {
  const params = useLive((s) => s.params);
  const mode = useLive((s) => s.mode);
  const [channel, setChannel] = useState("ECG");
  const [seed, setSeed] = useState(String(params.seed ?? 42));
  const num = (k: string, d = 0) => (typeof params[k] === "number" ? (params[k] as number) : d);

  return (
    <>
      <PageHeader
        title="Virtual Simulation Lab"
        subtitle="Deterministic educational signal generators. The same seed always reproduces the same signal. Every value produced here is simulated."
        icon={SlidersHorizontal}
        actions={<><ModeBadge large /><PauseButton /></>}
      />
      {mode !== "simulation" && (
        <div className="mb-4"><Note tone="warn">You are in hardware mode, so these controls have no visible effect. <Button size="sm" onClick={() => live.setMode("simulation")}>Switch to simulation</Button></Note></div>
      )}
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Card title="Generated signal" actions={<RecordingControls defaultName="Simulation lab run" />}>
            <div className="mb-3 flex flex-wrap gap-2">
              {CHANNELS.map((c) => (
                <button key={c.id} aria-pressed={channel === c.id} onClick={() => setChannel(c.id)} className={`min-h-10 rounded-xl border px-3 text-xs ${channel === c.id ? "border-violet-400 bg-violet-400/15 text-violet-700 dark:text-violet-300" : "border-line text-mute"}`}>
                  {c.label}
                </button>
              ))}
            </div>
            <Waveform channel={channel} seconds={channel === "NIBP" ? 40 : channel === "DUST" || channel === "TEMP" ? 30 : 6} height={260} color="#a78bfa" />
          </Card>
          <Card title="Reference configuration">
            <p className="mb-3 text-sm text-mute">Client reference ECG: 80 BPM at 1 mV peak (R wave) amplitude, low noise. This is a software signal, not an electrical generator output.</p>
            <Button variant="primary" onClick={() => { live.setParams({ heart_rate: 80, ecg_amplitude_mv: 1, noise: 0.005, baseline_drift: 0, motion_artifact: 0, interference: 0, clip_level: 0, electrode_off: false, comm_lost: false }); setChannel("ECG"); }}>
              Load 80 BPM · 1 mV ECG
            </Button>
          </Card>
          <Card title="Artifacts and failures">
            <div className="grid gap-3 sm:grid-cols-2">
              {ARTIFACTS.map((s) => <Slider key={s.key} label={s.label} value={num(s.key)} min={s.min} max={s.max} step={s.step} onChange={(v) => live.setParams({ [s.key]: v })} />)}
            </div>
            <div className="mt-3 flex flex-wrap gap-4">
              <Toggle checked={!!params.electrode_off} onChange={(v) => live.setParams({ electrode_off: v })} label="Electrode disconnected" />
              <Toggle checked={!!params.comm_lost} onChange={(v) => live.setParams({ comm_lost: v })} label="Communication lost" />
              <Toggle checked={num("mains_hz", 50) === 60} onChange={(v) => live.setParams({ mains_hz: v ? 60 : 50 })} label="60 Hz mains (instead of 50 Hz)" />
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Physiological settings">
            <div className="space-y-2">
              {SLIDERS.map((s) => <Slider key={s.key} label={s.label} value={num(s.key)} min={s.min} max={s.max} step={s.step} unit={s.unit} onChange={(v) => live.setParams({ [s.key]: v })} />)}
            </div>
          </Card>
          <Card title="Repeatability">
            <div className="flex gap-2">
              <Input type="number" value={seed} onChange={(e) => setSeed(e.target.value)} aria-label="Seed" />
              <Button onClick={() => live.setParams({ seed: Math.max(0, Math.floor(Number(seed) || 0)) })}>Set seed</Button>
            </div>
            <Button className="mt-2 w-full" icon={RotateCcw} onClick={() => live.restart()}>Restart signals from t = 0</Button>
            <p className="mt-2 text-xs text-mute">Sampling rates are fixed per channel (for example ECG 250 S/s, EMG 500 S/s, PCG 1000 S/s) to match the hardware profiles.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
