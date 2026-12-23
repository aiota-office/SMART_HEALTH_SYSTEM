import { Droplets, HeartPulse, Thermometer, Wind, Zap } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Waveform } from "../charts/Waveform";
import { ModeSwitch, PauseButton, RecordingControls, VitalCard } from "../components/live";
import { Badge, Card, Note, PageHeader } from "../components/ui";
import { useLive } from "../stores/live";
import { usePrefs } from "../stores/prefs";

export const CHANNELS: { id: string; label: string; color: string; hardware: boolean }[] = [
  { id: "ECG", label: "ECG", color: "#22d3ee", hardware: true },
  { id: "EEG", label: "EEG", color: "#a78bfa", hardware: true },
  { id: "EMG", label: "EMG", color: "#34d399", hardware: true },
  { id: "EOG", label: "EOG", color: "#fbbf24", hardware: true },
  { id: "PPG", label: "PPG (pulse wave)", color: "#f472b6", hardware: false },
  { id: "RESP", label: "Respiration", color: "#2dd4bf", hardware: false },
  { id: "PCG", label: "PCG (heart sound)", color: "#fb7185", hardware: false },
  { id: "GSR", label: "GSR", color: "#4ade80", hardware: true },
  { id: "NIBP", label: "NIBP cuff", color: "#f97316", hardware: false },
  { id: "BIOZ", label: "Bio-impedance", color: "#60a5fa", hardware: false },
  { id: "TEMP", label: "Temperature", color: "#facc15", hardware: true },
  { id: "DUST", label: "Dust (PM)", color: "#94a3b8", hardware: false },
];

export default function LiveMonitor() {
  const [selected, setSelected] = useState(["ECG", "RESP", "PPG"]);
  const [seconds, setSeconds] = useState(8);
  const mode = useLive((s) => s.mode);
  const kiosk = usePrefs((s) => s.kiosk);
  const toggle = (c: string) => setSelected((s) => (s.includes(c) ? s.filter((x) => x !== c) : s.length >= 6 ? s : [...s, c]));

  return (
    <>
      <PageHeader title="Live Health Monitor" subtitle="Up to six channels at once. Waveforms show raw values in the unit reported by the source." icon={HeartPulse} actions={<><ModeSwitch /><PauseButton /></>} />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <VitalCard k="heart_rate" icon={HeartPulse} accent="text-rose-400" />
        <VitalCard k="spo2" icon={Droplets} accent="text-sky-400" />
        <VitalCard k="respiration_rate" icon={Wind} accent="text-teal" />
        <VitalCard k="temperature" icon={Thermometer} accent="text-amber-400" />
        <VitalCard k="gsr" icon={Zap} accent="text-emerald" />
      </div>
      <Card className="mb-4" title="Channels" actions={<RecordingControls />}>
        <div className="flex flex-wrap gap-2">
          {CHANNELS.map((c) => (
            <button
              key={c.id}
              aria-pressed={selected.includes(c.id)}
              onClick={() => toggle(c.id)}
              className={`min-h-10 rounded-xl border px-3 text-sm ${selected.includes(c.id) ? "border-accent bg-accent/15 text-accent" : "border-line text-mute"}`}
            >
              {c.label}
              {mode === "hardware" && !c.hardware && <span className="ml-1 text-[10px]">(no hardware)</span>}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-2 text-xs text-mute">
            Window
            <select className="min-h-10 rounded-lg border border-line bg-bg-2 px-2 text-ink" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
              {[2, 4, 8, 15, 30].map((s) => <option key={s} value={s}>{s} s</option>)}
            </select>
          </label>
        </div>
        {mode === "hardware" && (
          <Note tone="warn">
            Hardware mode shows only data from registered devices. Channels without connected hardware stay empty — nothing is filled in.
          </Note>
        )}
      </Card>
      <div className="grid gap-3 xl:grid-cols-2">
        {selected.map((id) => {
          const c = CHANNELS.find((x) => x.id === id)!;
          return (
            <Card key={id} title={c.label} actions={<><Link to={`/anatomy?source=${id}`} className="text-xs text-accent underline">Show on 3D body</Link>{mode === "simulation" ? <Badge tone="sim">simulated</Badge> : <Badge tone="success">hardware</Badge>}</>}>
              <Waveform channel={id} color={c.color} seconds={seconds} height={kiosk ? 120 : 160} />
            </Card>
          );
        })}
      </div>
    </>
  );
}
