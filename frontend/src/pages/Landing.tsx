import { Activity, BrainCircuit, Cpu, FlaskConical, ShieldAlert, Waves } from "lucide-react";
import { motion } from "motion/react";
import { Link, Navigate } from "react-router-dom";
import { Logo } from "../app/Layout";
import { useAuth } from "../stores/auth";

const FEATURES = [
  { icon: Activity, title: "Real-time measurements", text: "ECG, EEG, EMG, EOG, SpO₂, respiration, temperature and GSR from lab sensors or the simulator." },
  { icon: BrainCircuit, title: "Interactive 3D anatomy", text: "Explore body systems and jump straight to the experiment that measures each organ." },
  { icon: Waves, title: "Scientific analytics", text: "Software oscilloscope, filters, FFT, R-peak detection and EEG band power." },
  { icon: FlaskConical, title: "14 guided experiments", text: "Theory, wiring, firmware, viva and automatically generated reports." },
  { icon: Cpu, title: "IoT laboratory", text: "ATmega2560 nodes, ESP32 gateways and a Raspberry Pi server with MQTT." },
];

export default function Landing() {
  const token = useAuth((s) => s.token);
  if (token) return <Navigate to="/dashboard" replace />;
  return (
    <div className="min-h-full scope-grid">
      <div className="mx-auto flex max-w-6xl flex-col gap-10 px-5 py-8 lg:py-14">
        <header className="flex items-center justify-between">
          <Logo />
          <Link to="/login" className="min-h-11 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-[#04111f]">
            Sign in
          </Link>
        </header>
        <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="max-w-3xl">
          <p className="mb-3 text-sm font-medium tracking-[0.2em] text-accent">EXPLORE · MEASURE · ANALYZE · INNOVATE</p>
          <h1 className="text-4xl leading-tight font-semibold tracking-tight lg:text-5xl">
            A biomedical engineering lab that runs on one Raspberry Pi — and works without the internet.
          </h1>
          <p className="mt-4 text-lg text-mute">
            Connect real sensors or start instantly with clearly labelled simulated signals. Every reading shows where it came from.
          </p>
        </motion.section>
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <motion.div key={f.title} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }} className="glass rounded-2xl border border-line p-5">
              <f.icon className="mb-3 size-6 text-accent" />
              <h2 className="font-semibold">{f.title}</h2>
              <p className="mt-1 text-sm text-mute">{f.text}</p>
            </motion.div>
          ))}
        </section>
        <p className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warn" />
          Educational and experimental platform only. It is not a medical device and must not be used for diagnosis, treatment or patient monitoring.
        </p>
      </div>
    </div>
  );
}
