import { useMutation, useQuery } from "@tanstack/react-query";
import { Activity, ArrowLeft, BookOpen, Cable, ClipboardCheck, Code2, Copy, Download, FileText, HelpCircle, ShieldAlert, Wrench } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Waveform } from "../charts/Waveform";
import { ModeBadge, ModeSwitch, RecordingControls } from "../components/live";
import { Badge, Button, Card, ErrorNote, Input, Loading, Note, PageHeader } from "../components/ui";
import { api, download, patch } from "../services/api";
import { useLive } from "../stores/live";
import { toast } from "../stores/toast";
import type { ComplianceItem, Connection, Experiment } from "../types";
import { saveBlob } from "../utils/measure";
import { AvailabilityBadge } from "./Experiments";
import { StatusBadge } from "./Compliance";

const COMPLIANCE_KEYS: Record<string, string[]> = {
  ecg: ["ECG", "ADC"], eeg: ["EEG", "BioAmp"], emg: ["EMG", "BioAmp"], eog: ["EOG", "BioAmp"], spo2: ["SpO2"],
  resp: ["Respiration"], nibp: ["NIBP"], bioz: ["Bio-impedance"], hr: ["ECG"], bt: ["ATmega2560"], gsr: ["ATmega2560"],
  pcg: ["ADC"], dust: ["Raspberry"], hhi: ["EMG"],
};

function wireColor(name: string): string {
  if (/VCC|5V|3V3|\+/.test(name)) return "#d93a3a";
  if (/GND/.test(name)) return "#64748b";
  if (/SDA|SCL|D20|D21/.test(name)) return "#2f6fd6";
  return "#0e9294";
}

export function WiringDiagram({ connections, controller }: { connections: Connection[]; controller: string }) {
  if (!connections.length) return <p className="text-sm text-mute">No physical wiring: this module runs in simulation only.</p>;
  const rowH = 44;
  const h = connections.length * rowH + 50;
  return (
    <svg viewBox={`0 0 640 ${h}`} className="w-full max-w-2xl" role="img" aria-label="Wiring diagram">
      <rect x="10" y="10" width="200" height={h - 20} rx="12" style={{ fill: "color-mix(in srgb, var(--accent) 6%, transparent)", stroke: "color-mix(in srgb, var(--accent) 40%, transparent)" }} />
      <text x="110" y="32" textAnchor="middle" fill="currentColor" fontSize="13" fontWeight="600">Sensor</text>
      <rect x="430" y="10" width="200" height={h - 20} rx="12" style={{ fill: "color-mix(in srgb, var(--emerald) 6%, transparent)", stroke: "color-mix(in srgb, var(--emerald) 40%, transparent)" }} />
      <text x="530" y="32" textAnchor="middle" fill="currentColor" fontSize="13" fontWeight="600">{controller.split(":")[0].slice(0, 26)}</text>
      {connections.map((c, i) => {
        const y = 60 + i * rowH;
        const color = wireColor(`${c.from} ${c.to}`);
        return (
          <g key={i}>
            <circle cx="210" cy={y} r="5" fill={color} />
            <circle cx="430" cy={y} r="5" fill={color} />
            <path d={`M210 ${y} C 320 ${y}, 320 ${y}, 430 ${y}`} stroke={color} strokeWidth="3" fill="none" />
            <text x="200" y={y + 4} textAnchor="end" fill="currentColor" fontSize="12">{c.from.replace("Sensor ", "")}</text>
            <text x="440" y={y + 4} fill="currentColor" fontSize="12">{c.to.replace("Mega ", "")}</text>
            <text x="320" y={y - 8} textAnchor="middle" fill="currentColor" opacity="0.6" fontSize="10">{c.note}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Section({ id, title, icon, children }: { id: string; title: string; icon?: typeof BookOpen; children: ReactNode }) {
  return (
    <Card title={title} icon={icon}>
      <div id={id} className="space-y-2 text-sm leading-relaxed">{children}</div>
    </Card>
  );
}

const List = ({ items, ordered }: { items: string[]; ordered?: boolean }) =>
  ordered ? <ol className="list-decimal space-y-1 pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ol> : <ul className="list-disc space-y-1 pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul>;

export default function ExperimentDetail() {
  const { code = "" } = useParams();
  const exp = useQuery({ queryKey: ["experiment", code], queryFn: () => api<Experiment>(`/experiments/${code}`) });
  const compliance = useQuery({ queryKey: ["compliance"], queryFn: () => api<ComplianceItem[]>("/compliance") });
  const lastSession = useLive((s) => s.lastSessionId);
  const mode = useLive((s) => s.mode);
  const [values, setValues] = useState<Record<string, string>>({});
  const [reveal, setReveal] = useState<Set<number>>(new Set());
  const [conclusion, setConclusion] = useState("");
  const save = useMutation({
    mutationFn: (sessionId: number) => {
      const lines = (exp.data?.observations ?? []).map((o) => `${o}: ${values[o] || "-"}`);
      return patch<{ xp_gained: number }>(`/sessions/${sessionId}`, { observations: [...lines, "", `Conclusion: ${conclusion}`].join("\n") });
    },
    onSuccess: (r) => toast(r.xp_gained ? `Observations saved. +${r.xp_gained} XP` : "Observations saved to the recording", "success"),
  });

  if (exp.isLoading) return <Loading rows={6} />;
  if (!exp.data) return <ErrorNote error={exp.error ?? "Experiment not found"} />;
  const e = exp.data;
  const keys = COMPLIANCE_KEYS[e.code] ?? [];
  const related = (compliance.data ?? []).filter((c) => keys.some((k) => c.requirement.includes(k)));
  const filled = e.observations.every((o) => values[o]?.trim()) && conclusion.trim().length >= 10;

  return (
    <>
      <Link to="/experiments" className="mb-2 inline-flex min-h-10 items-center gap-1 text-sm text-mute hover:text-accent">
        <ArrowLeft className="size-4" /> All experiments
      </Link>
      <PageHeader title={e.title} subtitle={e.objective} actions={<><AvailabilityBadge value={e.availability} /><ModeBadge /></>} />
      {e.availability === "pending" && <div className="mb-4"><Note tone="sim">No hardware for this module has been procured. Everything below runs on simulated signals, which are labelled as such.</Note></div>}
      <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
        <div className="space-y-4">
          <Card title="Live measurement" icon={Activity} actions={<ModeSwitch />}>
            <Waveform channel={e.channel} seconds={6} height={170} />
            <p className="mt-2 text-xs text-mute">
              Channel {e.channel} · {e.sample_rate} samples/s in simulation · unit {e.unit} (simulation) — hardware streams report their own unit.
            </p>
            <div className="mt-3"><RecordingControls experiment={e.code} defaultName={`${e.title}`} /></div>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <Link className="text-accent underline" to={`/oscilloscope?channel=${e.channel}`}>Open in oscilloscope</Link>
              <Link className="text-accent underline" to="/analytics">Analyse a recording</Link>
              {e.code === "bt" && <Link className="font-medium text-accent underline" to="/lab/temperature">Open the live MLX90614 dashboard</Link>}
              {["ecg", "eeg", "emg", "eog", "gsr"].includes(e.code) && <Link className="font-medium text-accent underline" to="/lab/biosignals">Open the live ESP32 board lab</Link>}
            </div>
          </Card>
          <Section id="theory" title="Theory and measurement principle" icon={BookOpen}>
            <p>{e.theory}</p>
            <p><span className="font-medium">Principle: </span>{e.principle}</p>
          </Section>
          <Section id="hardware" title="Components, sensor and controller" icon={Cable}>
            <List items={e.components} />
            <p><span className="font-medium">Sensor specification: </span>{e.sensor}</p>
            <p><span className="font-medium">Controller: </span>{e.controller}</p>
          </Section>
          <Section id="wiring" title="Connection diagram and pin mapping" icon={Cable}>
            <WiringDiagram connections={e.connections} controller={e.controller} />
            {e.connections.length > 0 && (
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-mute"><tr><th className="py-1">Sensor pin</th><th>Controller pin</th><th>Note</th></tr></thead>
                <tbody>{e.connections.map((c) => <tr key={c.from} className="border-t border-line"><td className="py-1.5">{c.from}</td><td>{c.to}</td><td className="text-mute">{c.note}</td></tr>)}</tbody>
              </table>
            )}
            <Note tone="warn">Check the pin labels on your delivered board revision before powering up. Never connect a 5 V signal directly to an ESP32 pin.</Note>
          </Section>
          <Section id="setup" title="Hardware setup and software procedure" icon={Wrench}>
            <p className="font-medium">Hardware setup</p>
            <List items={e.setup} ordered />
            <p className="font-medium">Software procedure</p>
            <List items={e.procedure} ordered />
            <p><span className="font-medium">Calibration: </span>{e.calibration} <Link className="text-accent underline" to="/calibration">Calibration Center</Link></p>
          </Section>
          {e.firmware_file && (
            <Section id="firmware" title="Firmware" icon={Code2}>
              <div className="flex gap-2">
                <Button size="sm" icon={Copy} onClick={() => navigator.clipboard.writeText(e.firmware_file!.code).then(() => toast("Firmware copied", "success"), () => toast("Clipboard is not available here", "error"))}>Copy</Button>
                <Button size="sm" icon={Download} onClick={() => saveBlob(new Blob([e.firmware_file!.code], { type: "text/plain" }), e.firmware_file!.name)}>Download</Button>
              </div>
              <pre className="max-h-96 overflow-auto rounded-xl border border-line bg-code p-3 font-mono text-xs leading-5">{e.firmware_file.code}</pre>
              <p className="text-xs text-mute">PlatformIO project: firmware/sensor_examples (see the Documentation page for build and upload steps).</p>
            </Section>
          )}
        </div>
        <div className="space-y-4">
          <Section id="analysis" title="Signal analysis and expected output" icon={Activity}>
            <p>{e.analysis}</p>
            <p><span className="font-medium">Expected (illustrative): </span>{e.expected}</p>
          </Section>
          <Section id="observations" title="Observation table" icon={ClipboardCheck}>
            {e.observations.map((o) => (
              <label key={o} className="grid grid-cols-[1fr_1fr] items-center gap-2">
                <span>{o}</span>
                <Input value={values[o] ?? ""} onChange={(ev) => setValues({ ...values, [o]: ev.target.value })} aria-label={o} />
              </label>
            ))}
            <label className="block">Conclusion <Input aria-label="Conclusion" value={conclusion} onChange={(ev) => setConclusion(ev.target.value)} /></label>
            <p className="text-xs text-mute">
              Record a session first, then save. {mode === "simulation" ? "Your recording is simulated and the report will say so." : ""}
            </p>
            <Button variant="primary" disabled={!lastSession || !filled} loading={save.isPending} onClick={() => lastSession && save.mutate(lastSession)}>
              {lastSession ? `Save to recording #${lastSession}` : "Record a session first"}
            </Button>
            {lastSession && (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" icon={FileText} onClick={() => download(`/reports/${lastSession}.pdf`, "report.pdf")}>PDF report</Button>
                <Button size="sm" onClick={() => download(`/reports/${lastSession}.csv`, "report.csv")}>CSV</Button>
              </div>
            )}
          </Section>
          <Section id="outcomes" title="Learning outcomes"><List items={e.outcomes} /></Section>
          <Section id="viva" title="Viva questions" icon={HelpCircle}>
            {e.viva.map((v, i) => (
              <div key={v.q} className="rounded-xl border border-line p-2.5">
                <p className="font-medium">{v.q}</p>
                {reveal.has(i) ? <p className="mt-1 text-mute">{v.a}</p> : <Button size="sm" variant="ghost" onClick={() => setReveal(new Set(reveal).add(i))}>Show answer</Button>}
              </div>
            ))}
          </Section>
          <Section id="safety" title="Safety precautions" icon={ShieldAlert}><List items={e.safety} /></Section>
          <Section id="troubleshooting" title="Troubleshooting" icon={Wrench}><List items={e.troubleshooting} /></Section>
          <Section id="compliance" title="Client specification compliance" icon={ClipboardCheck}>
            {related.length ? related.map((c) => (
              <div key={c.requirement} className="flex items-start justify-between gap-2 border-b border-line pb-2 last:border-0">
                <div><p className="font-medium">{c.requirement}</p><p className="text-xs text-mute">{c.action}</p></div>
                <StatusBadge status={c.status} />
              </div>
            )) : <p className="text-mute">No client requirement is specific to this module.</p>}
            <Link to="/compliance" className="text-accent underline">Full compliance tracker</Link>
          </Section>
          <Badge tone="neutral">Code: {e.code}</Badge>
        </div>
      </div>
    </>
  );
}
