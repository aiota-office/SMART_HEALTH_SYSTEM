import { Activity, Brain, Droplets, Fingerprint, HeartPulse, Thermometer, Wind, type LucideIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { SCALAR_STALE_MS, STALE_MS, useLive, type HardwareStatus, type Scalar } from "../stores/live";
import { usePrefs } from "../stores/prefs";
import { acquireFor } from "../app/acquire";
import { useNow } from "./live";

/**
 * Body digital twin: the kit's sensors placed where they measure on the body, each showing what the
 * platform is actually receiving. A value appears only when a reading arrived recently; it is marked
 * hardware or simulated by its own source, and anything else reads "Not connected" with how to acquire it.
 */
export interface TwinSpot {
  id: string;
  title: string;
  board: string;
  icon: LucideIcon;
  /** Point on the body (body coordinates, 320 × 620). */
  x: number;
  y: number;
  side: "left" | "right";
  labelY: number;
  scalar?: string;
  /** Key in ACQUIRE that explains how to get this reading. */
  acquire: string;
  /** Adapter sensor names whose live stream feeds this point. */
  sensors: string[];
  link: string;
  what: string;
}

export const SPOTS: TwinSpot[] = [
  { id: "brain", title: "Brain & eyes · EEG / EOG", board: "BioAmp EXG Pill · SH-EXG-001/002", icon: Brain, x: 150, y: 44, side: "left", labelY: 30, acquire: "EEG", sensors: ["BIOAMP_EXG"], link: "/lab/biosignals",
    what: "Electrodes on the scalp (EEG) or beside the eyes (EOG) pick up microvolt potentials; the BioAmp EXG Pill amplifies them for the ESP32's 12-bit ADC." },
  { id: "temp", title: "Skin temperature", board: "MLX90614 IR · SH-TEMP-001", icon: Thermometer, x: 176, y: 58, side: "right", labelY: 70, scalar: "temperature", acquire: "temperature", sensors: ["MLX90614"], link: "/lab/temperature",
    what: "An infrared thermometer reads skin surface temperature without contact. Surface temperature is not core body temperature." },
  { id: "heart", title: "Heart · ECG", board: "DFRobot SEN0213 · SH-ECG-001", icon: HeartPulse, x: 176, y: 196, side: "right", labelY: 190, scalar: "heart_rate", acquire: "heart_rate", sensors: ["DFROBOT_ECG"], link: "/lab/biosignals",
    what: "Three chest or limb electrodes record the heart's electrical activity; heart rate is computed from R-peaks." },
  { id: "breath", title: "Breathing · radar", board: "MR60BHA2 60 GHz · SH-RESP-001", icon: Wind, x: 136, y: 232, side: "left", labelY: 200, scalar: "respiration_rate", acquire: "respiration_rate", sensors: ["MR60BHA2"], link: "/lab/biosignals",
    what: "A 60 GHz radar in front of the chest senses breathing movement without contact. Values are module-reported and unvalidated." },
  { id: "muscle", title: "Muscle · EMG", board: "Grove EMG v4.1 · SH-EMG-001", icon: Activity, x: 62, y: 300, side: "left", labelY: 330, acquire: "EMG", sensors: ["GROVE_EMG"], link: "/lab/biosignals",
    what: "Electrodes on the forearm pick up muscle activation; the Grove board outputs an envelope that rises with effort." },
  { id: "spo2", title: "Blood oxygen · SpO₂", board: "DFRobot SEN0518 · SH-OXI-001", icon: Droplets, x: 266, y: 420, side: "right", labelY: 400, scalar: "spo2", acquire: "spo2", sensors: ["SEN0518"], link: "/lab/biosignals",
    what: "A fingertip optical module reports pulse rate and SpO₂. Values are module-reported and unvalidated." },
  { id: "gsr", title: "Skin conductance · GSR", board: "Grove GSR · SH-GSR-001", icon: Fingerprint, x: 54, y: 420, side: "left", labelY: 450, scalar: "gsr", acquire: "gsr", sensors: ["GROVE_GSR"], link: "/lab/biosignals",
    what: "Two finger electrodes measure how easily a tiny current passes through the skin, which changes with sweat-gland activity." },
];

export type SpotTone = "hw" | "sim" | "off";
export interface SpotState { tone: SpotTone; value: string; note: string }

const UNITS: Record<string, string> = { degC: "°C", uS: "µS", bpm: "bpm", "%": "%", brpm: "br/min" };

function format(s: Scalar, key: string): string {
  const digits = key === "temperature" || key === "gsr" ? 1 : 0;
  return `${s.value!.toFixed(digits)} ${UNITS[s.unit] ?? s.unit}`;
}

export function spotState(spot: TwinSpot, scalars: Record<string, Scalar>, hw: HardwareStatus | null, mode: string, lastDataAt: number | null, now: number): SpotState {
  const s = spot.scalar ? scalars[spot.scalar] : undefined;
  if (s && s.value !== null && s.quality !== "invalid" && now - s.at < SCALAR_STALE_MS) {
    return { tone: s.mode === "hardware" ? "hw" : "sim", value: format(s, spot.scalar!), note: s.mode === "hardware" ? s.source ?? "Hardware reading" : "Simulated value" };
  }
  if (hw && hw.state === "connected" && !hw.stale && hw.sensor && spot.sensors.includes(hw.sensor)) {
    return { tone: hw.mode === "simulation" ? "sim" : "hw", value: "Streaming", note: `${hw.device_uid ?? hw.sensor} on ${hw.port ?? "link"}` };
  }
  if (mode === "simulation" && lastDataAt && now - lastDataAt < STALE_MS) {
    return { tone: "sim", value: spot.scalar ? "Waiting" : "Simulated", note: "Signal from the software simulator" };
  }
  const how = acquireFor(spot.acquire);
  return { tone: "off", value: "Not connected", note: how?.board ? `Acquire with ${how.board}` : "No board sending this measurement" };
}

const TONE = {
  hw: { color: "#34d399", label: "Hardware" },
  sim: { color: "#a78bfa", label: "Simulated" },
  off: { color: "#64748b", label: "Not connected" },
} as const;

export function useSpotStates(): Record<string, SpotState> {
  const scalars = useLive((s) => s.scalars);
  const hardware = useLive((s) => s.hardware);
  const mode = useLive((s) => s.mode);
  const lastDataAt = useLive((s) => s.lastDataAt);
  const now = useNow();
  return Object.fromEntries(SPOTS.map((sp) => [sp.id, spotState(sp, scalars, hardware, mode, lastDataAt, now)]));
}

/** Silhouette shapes, drawn twice: once wide as the glowing outline, once as the body fill. */
function Silhouette({ fill, grow }: { fill: string; grow: number }) {
  const limb = { fill: "none", stroke: fill, strokeLinecap: "round" as const };
  return (
    <g fill={fill} stroke={fill} strokeWidth={grow} strokeLinejoin="round">
      <ellipse cx="160" cy="62" rx="36" ry="44" />
      <rect x="146" y="98" width="28" height="34" rx="6" />
      <path d="M118 128 Q160 120 202 128 L230 140 Q246 148 244 172 L232 262 Q218 302 210 336 L216 382 L104 382 L110 336 Q102 302 88 262 L76 172 Q74 148 90 140 Z" />
      <path d="M84 156 Q64 240 60 300 Q56 350 54 396" {...limb} strokeWidth={26 + grow} />
      <path d="M236 156 Q256 240 260 300 Q264 350 266 396" {...limb} strokeWidth={26 + grow} />
      <ellipse cx="54" cy="414" rx="13" ry="19" />
      <ellipse cx="266" cy="414" rx="13" ry="19" />
      <path d="M134 376 Q130 480 132 594" {...limb} strokeWidth={38 + grow} />
      <path d="M186 376 Q190 480 188 594" {...limb} strokeWidth={38 + grow} />
      <ellipse cx="126" cy="606" rx="20" ry="9" />
      <ellipse cx="194" cy="606" rx="20" ry="9" />
    </g>
  );
}

export function BodyTwin({ selected, onSelect, compact = false }: { selected?: string | null; onSelect?: (id: string) => void; compact?: boolean }) {
  const states = useSpotStates();
  const navigate = useNavigate();
  const still = usePrefs((s) => s.reducedMotion || s.performance);
  const heartRate = useLive((s) => s.scalars.heart_rate);
  const beatS = states.heart.tone !== "off" && heartRate?.value ? Math.min(2, Math.max(0.3, 60 / heartRate.value)) : null;
  const OX = 180; // body offset inside the 680-wide view
  const labelW = 196;

  return (
    <div className="relative overflow-hidden rounded-2xl" style={{ background: "radial-gradient(circle at 50% 35%, #15406f 0%, #0b2346 55%, #081a35 100%)" }}>
      <svg viewBox="0 0 680 630" className="block h-auto w-full" role="img" aria-label="Body digital twin with sensor positions">
        <defs>
          <filter id="tw-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
          <linearGradient id="tw-scan" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#5eead4" stopOpacity="0" />
            <stop offset="1" stopColor="#5eead4" stopOpacity="0.35" />
          </linearGradient>
          <pattern id="tw-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M24 0H0V24" fill="none" stroke="#ffffff" strokeOpacity="0.05" />
          </pattern>
        </defs>
        <rect width="680" height="630" fill="url(#tw-grid)" />
        <ellipse cx="340" cy="612" rx="120" ry="12" fill="#5eead4" fillOpacity="0.12" />

        <g transform={`translate(${OX} 4)`}>
          <g filter="url(#tw-glow)" opacity="0.8"><Silhouette fill="#38bdf8" grow={6} /></g>
          <Silhouette fill="#38bdf8" grow={3} />
          <Silhouette fill="#0f3460" grow={0} />
          {/* faint anatomy hints */}
          <g fill="none" stroke="#7dd3fc" strokeOpacity="0.25" strokeWidth="1.2">
            <path d="M160 132 V370" strokeDasharray="3 5" />
            <ellipse cx="140" cy="218" rx="22" ry="44" />
            <ellipse cx="180" cy="218" rx="22" ry="44" />
            <path d="M136 50 Q160 30 184 50 Q190 70 176 80 Q160 86 144 80 Q130 70 136 50 Z" />
          </g>
          <path d="M176 186 c-6 -8 -18 -4 -16 6 c2 8 16 16 16 16 s14 -8 16 -16 c2 -10 -10 -14 -16 -6 z" fill="#f87171" fillOpacity={states.heart.tone === "off" ? 0.25 : 0.85}
            style={beatS && !still ? { animation: `hb-ping ${beatS}s ease-out infinite`, transformOrigin: "176px 196px", transformBox: "view-box" } : undefined} />
          {!still && <rect x="40" y="0" width="240" height="24" fill="url(#tw-scan)" className="twin-scan" />}
        </g>

        {SPOTS.map((sp) => {
          const st = states[sp.id];
          const c = TONE[st.tone].color;
          const px = sp.x + OX;
          const py = sp.y + 4;
          const lx = sp.side === "left" ? 12 : 680 - 12 - labelW;
          const edge = sp.side === "left" ? lx + labelW : lx;
          const active = selected === sp.id;
          const go = () => (onSelect ? onSelect(sp.id) : navigate(sp.link));
          return (
            <g key={sp.id} className="cursor-pointer" onClick={go} role="button" tabIndex={0} aria-label={`${sp.title}: ${st.value}`}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && go()}>
              <path d={`M${px} ${py} L${sp.side === "left" ? px - 24 : px + 24} ${sp.labelY + 26} L${edge} ${sp.labelY + 26}`} fill="none" stroke={c} strokeOpacity="0.6" strokeWidth="1.2" />
              {st.tone !== "off" && !still && <circle cx={px} cy={py} r="9" fill={c} fillOpacity="0.35" className="hb-ping" style={{ transformOrigin: `${px}px ${py}px` }} />}
              <circle cx={px} cy={py} r="6" fill={c} stroke="#ffffff" strokeWidth="1.5" />
              <rect x={lx} y={sp.labelY} width={labelW} height="54" rx="10" fill="#0b2346" fillOpacity="0.85" stroke={active ? "#ffffff" : c} strokeOpacity={active ? 0.9 : 0.55} strokeWidth={active ? 2 : 1} />
              <text x={lx + 12} y={sp.labelY + 18} fill="#cbd5e1" fontSize="11">{sp.title}</text>
              <text x={lx + 12} y={sp.labelY + 38} fill="#ffffff" fontSize="16" fontWeight="600">{st.value}</text>
              {st.tone !== "off" && <text x={lx + labelW - 10} y={sp.labelY + 38} fill={c} fontSize="10" textAnchor="end">{TONE[st.tone].label}</text>}
              {!compact && <title>{`${sp.board} — ${st.note}`}</title>}
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 px-4 py-2.5 text-[11px] text-slate-300">
        {(Object.keys(TONE) as SpotTone[]).map((k) => (
          <span key={k} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: TONE[k].color }} />{TONE[k].label}</span>
        ))}
        <span className="ml-auto">Educational model — sensor positions, not a diagnosis.</span>
      </div>
    </div>
  );
}
