import { ArrowRight, Bluetooth, Droplets, FlaskConical, HeartPulse, PlugZap, ScanHeart, ShieldAlert, Thermometer, Usb, Wifi, Wind, Zap } from "lucide-react";
import { motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { NAV, PINNED, type NavItem } from "../app/nav";
import { BodyTwin, SPOTS, useSpotStates } from "../components/BodyTwin";
import { HealthBackdrop } from "../components/HealthBackdrop";
import { VitalCard } from "../components/live";
import { Badge, Card, cn } from "../components/ui";
import { can, useAuth } from "../stores/auth";
import { useLive } from "../stores/live";

const ABOUT: Record<string, string> = {
  dashboard: "Vitals, waveforms and system status at a glance",
  live: "Real-time ECG, EEG, EMG, SpO₂ and more",
  twin: "Body and hardware digital twins",
  biosignals: "Connect an ESP32 board by USB, Bluetooth or Wi-Fi",
  temperature: "MLX90614 infrared skin temperature",
  devices: "Register boards and gateways",
  firmware: "Put the program on a new board from the browser",
  calibration: "Calibration profiles for each sensor",
  oscilloscope: "Trigger, cursors and measurements",
  analytics: "Filters, FFT, heart rate and band power",
  recordings: "Play back and compare saved sessions",
  reports: "PDF, CSV, Excel and JSON reports",
  experiments: "14 guided biomedical experiments",
  anatomy: "Interactive 3D body and sensor sources",
  simulation: "Labelled simulated signals and artefacts",
  faults: "Find and fix wiring and signal faults",
  learning: "Lessons and progress",
  quizzes: "Assessments with scoring",
  achievements: "XP, badges and certificate",
  assistant: "Ask the offline lab assistant",
  faculty: "Review students and assignments",
  admin: "Users, roles and audit log",
  compliance: "Specification checklist",
};

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

const LINK_ICON = { usb: Usb, bluetooth: Bluetooth, wifi: Wifi, mock: PlugZap } as const;

function BoardLink() {
  const hw = useLive((s) => s.hardware);
  const connected = hw?.state === "connected";
  const Icon = (hw?.link && LINK_ICON[hw.link]) || PlugZap;
  return (
    <Card title="Board connection" icon={Icon} actions={<Link to="/lab/biosignals" className="text-xs font-medium text-accent hover:underline">Open lab</Link>}>
      {connected ? (
        <div className="space-y-1 text-sm">
          <p className="flex items-center gap-2 font-medium"><span className="size-2 rounded-full bg-emerald" /> {hw.remote_device_id ?? hw.device_uid ?? hw.sensor ?? "Board"} connected</p>
          <p className="text-mute">{hw.link ?? hw.transport} · {hw.port ?? "—"} · {hw.readings} readings{hw.stale ? " · no recent data" : ""}</p>
        </div>
      ) : (
        <div className="space-y-2 text-sm">
          <p className="text-mute">No board connected. Plug an ESP32 board in by USB or pair it over Bluetooth, then connect it from the Biosignal Lab.</p>
          {hw?.state === "reconnecting" && <Badge tone="warn">Reconnecting…</Badge>}
        </div>
      )}
    </Card>
  );
}

function TwinSummary() {
  const states = useSpotStates();
  const counts = { hw: 0, sim: 0, off: 0 };
  SPOTS.forEach((s) => counts[states[s.id].tone]++);
  return (
    <p className="text-xs text-mute">
      {counts.hw} from hardware · {counts.sim} simulated · {counts.off} unavailable
    </p>
  );
}

export default function Home() {
  const { t } = useTranslation();
  const user = useAuth((s) => s.user);
  const allowed = (i: NavItem) => (!i.permission || can(user, i.permission)) && (!i.anyOf || i.anyOf.some((p) => can(user, p)));
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length);
  const first = user?.full_name?.split(" ")[0];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Hero */}
      <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="relative isolate overflow-hidden rounded-3xl shadow-card">
        <HealthBackdrop />
        <div className="relative flex min-h-[260px] flex-col justify-between gap-6 p-6 text-white sm:p-8 lg:p-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-[0.22em] text-teal-200/90">SMART HEALTH IoT LAB · AIOTA</p>
            <h1 className="mt-2 text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">
              {greeting()}{first ? `, ${first}` : ""}.
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-200 sm:text-base">
              Measure real body signals from the ESP32 sensor kit, explore them on a digital twin, and learn how each one works — all on your lab network, no internet needed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/live" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-[#0b2346] hover:bg-slate-100">
              <HeartPulse className="size-4" /> Live Monitor
            </Link>
            <Link to="/lab/biosignals" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 text-sm font-medium backdrop-blur hover:bg-white/20">
              <Zap className="size-4" /> Connect a board
            </Link>
            <Link to="/experiments" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 text-sm font-medium backdrop-blur hover:bg-white/20">
              <FlaskConical className="size-4" /> Experiments
            </Link>
          </div>
        </div>
      </motion.section>

      {/* Twin + vitals */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card
          title="Digital Twin"
          icon={ScanHeart}
          actions={<Link to="/twin" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">Full view <ArrowRight className="size-3.5" /></Link>}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-mute">Each kit sensor at the place it measures. Click a point to open its lab.</p>
            <TwinSummary />
          </div>
          <BodyTwin compact />
        </Card>
        <div className="space-y-6">
          <Card title="Vital signs">
            <div className="grid grid-cols-2 gap-3">
              <VitalCard k="heart_rate" icon={HeartPulse} accent="text-danger" />
              <VitalCard k="spo2" icon={Droplets} accent="text-accent" />
              <VitalCard k="respiration_rate" icon={Wind} accent="text-teal" />
              <VitalCard k="temperature" icon={Thermometer} accent="text-warn" />
            </div>
          </Card>
          <BoardLink />
          <Card title="Getting started">
            <ol className="space-y-2.5 text-sm">
              {[
                ["New board?", "Upload its program from Firmware Upload.", "/firmware", "firmware.flash"],
                ["Connect it", "USB, Bluetooth or Wi-Fi in the Biosignal Lab.", "/lab/biosignals", ""],
                ["Watch and record", "Live Monitor, then save a recording.", "/live", ""],
                ["Analyse and report", "Signal Analytics and Reports.", "/analytics", ""],
              ]
                .filter(([, , , perm]) => !perm || can(user, perm))
                .map(([title, text, to], n) => (
                  <li key={to} className="flex gap-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-semibold text-accent">{n + 1}</span>
                    <span><Link to={to} className="font-medium text-ink hover:text-accent">{title}</Link> <span className="text-mute">{text}</span></span>
                  </li>
                ))}
            </ol>
          </Card>
        </div>
      </div>

      {/* Module launcher */}
      <section>
        <h2 className="mb-3 text-lg font-semibold tracking-tight">Explore the lab</h2>
        <div className="columns-1 gap-4 md:columns-2 xl:columns-3">
          {[{ group: "start", icon: ScanHeart, items: PINNED.filter((i) => i.key !== "home") }, ...groups].map((g) => (
            <div key={g.group} className="mb-4 break-inside-avoid rounded-2xl border border-line bg-panel p-4 shadow-card">
              <p className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-[0.12em] text-mute uppercase">
                <g.icon className="size-4 text-accent" /> {g.group === "start" ? "Monitor" : t(`nav.${g.group}`)}
              </p>
              <ul className="space-y-1">
                {g.items.map((i) => (
                  <li key={i.key}>
                    <Link to={i.path} className={cn("group flex items-start gap-3 rounded-xl p-2 transition-colors hover:bg-hover")}>
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent"><i.icon className="size-4" /></span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink group-hover:text-accent">{t(`nav.${i.key}`)}</span>
                        <span className="block text-xs text-mute">{ABOUT[i.key]}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <p className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm">
        <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warn" />
        Educational and experimental platform only. It is not a medical device and must not be used for diagnosis, treatment or patient monitoring.
      </p>
    </div>
  );
}
