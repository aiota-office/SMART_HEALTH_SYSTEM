import { useMutation, useQuery } from "@tanstack/react-query";
import { Activity, Plus, Trash2 } from "lucide-react";
import { lazy, Suspense, useMemo, useState } from "react";
import { LineChart } from "../charts/LineChart";
import { Badge, Button, Card, Empty, ErrorNote, Input, Note, PageHeader, Select, Skeleton, Tabs } from "../components/ui";
import { api, post } from "../services/api";
import { buffers, useChannels, useLive } from "../stores/live";
import type { Analysis, SessionRow } from "../types";
import { fmt } from "../utils/measure";

const BarChart = lazy(() => import("../charts/BarChart").then((m) => ({ default: m.BarChart })));

type Step = { type: string; low?: number; high?: number; freq?: number; window?: number; order?: number };

const PRESETS: Record<string, Step[]> = {
  ECG: [{ type: "notch", freq: 50 }, { type: "bandpass", low: 0.5, high: 40 }],
  EEG: [{ type: "notch", freq: 50 }, { type: "bandpass", low: 0.5, high: 45 }],
  EMG: [{ type: "highpass", low: 20 }],
  EOG: [{ type: "bandpass", low: 0.5, high: 4.5 }],
  GSR: [{ type: "lowpass", high: 1 }],
  RESP: [{ type: "bandpass", low: 0.1, high: 1 }],
};

function StepEditor({ steps, setSteps }: { steps: Step[]; setSteps: (s: Step[]) => void }) {
  const update = (i: number, patch: Partial<Step>) => setSteps(steps.map((s, j) => (i === j ? { ...s, ...patch } : s)));
  return (
    <div className="space-y-2">
      {steps.map((s, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2 rounded-xl border border-line p-2">
          <Select className="w-40" value={s.type} onChange={(e) => update(i, { type: e.target.value })} aria-label="Filter type">
            <option value="dc">DC offset removal</option>
            <option value="baseline">Baseline correction</option>
            <option value="moving_average">Moving average</option>
            <option value="lowpass">Butterworth low-pass</option>
            <option value="highpass">Butterworth high-pass</option>
            <option value="bandpass">Butterworth band-pass</option>
            <option value="notch">Notch</option>
            <option value="normalize">Normalise</option>
          </Select>
          {["highpass", "bandpass"].includes(s.type) && <label className="w-24 text-xs text-mute">Low Hz<Input type="number" step="any" value={s.low ?? 0.5} onChange={(e) => update(i, { low: Number(e.target.value) })} /></label>}
          {["lowpass", "bandpass"].includes(s.type) && <label className="w-24 text-xs text-mute">High Hz<Input type="number" step="any" value={s.high ?? 40} onChange={(e) => update(i, { high: Number(e.target.value) })} /></label>}
          {s.type === "notch" && <Select className="w-28" value={s.freq ?? 50} onChange={(e) => update(i, { freq: Number(e.target.value) })} aria-label="Notch frequency"><option value={50}>50 Hz</option><option value={60}>60 Hz</option></Select>}
          {s.type === "moving_average" && <label className="w-24 text-xs text-mute">Window<Input type="number" min={1} value={s.window ?? 5} onChange={(e) => update(i, { window: Number(e.target.value) })} /></label>}
          <Button size="icon" variant="ghost" aria-label="Remove step" onClick={() => setSteps(steps.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button>
        </div>
      ))}
      <Button size="sm" icon={Plus} onClick={() => setSteps([...steps, { type: "lowpass", high: 40 }])} disabled={steps.length >= 8}>Add step</Button>
    </div>
  );
}

function Specific({ channel, data, fs }: { channel: string; data: Analysis; fs: number }) {
  const s = data.specific as Record<string, unknown> | undefined;
  if (!s) return null;
  if (channel === "EEG") {
    const bands = s.relative_power as Record<string, number | null>;
    return (
      <Card title="EEG relative band power (educational)">
        <Suspense fallback={<Skeleton className="h-56" />}>
          <BarChart labels={Object.keys(bands)} values={Object.values(bands)} yLabel="Relative power" />
        </Suspense>
        <p className="text-xs text-mute">A band shown empty is above half the sampling rate and cannot be measured. A single channel says nothing about which brain region is active.</p>
        {(s.artifacts as string[]).length > 0 && <Note tone="warn">Artifacts: {(s.artifacts as string[]).join(", ")}</Note>}
      </Card>
    );
  }
  if (channel === "ECG") {
    const peaks = (s.r_peaks as number[]) ?? [];
    const hrv = s.hrv as { sdnn_ms: number; rmssd_ms: number } | undefined;
    return (
      <Card title="ECG: R-peaks and RR intervals">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-mute">Heart rate (median RR)</dt><dd>{s.heart_rate_bpm ? `${fmt(s.heart_rate_bpm as number)} bpm` : (s.note as string) ?? "—"}</dd>
          <dt className="text-mute">Beats detected</dt><dd>{peaks.length}</dd>
          <dt className="text-mute">SDNN / RMSSD</dt><dd>{hrv ? `${fmt(hrv.sdnn_ms)} ms / ${fmt(hrv.rmssd_ms)} ms` : (s.hrv_note as string) ?? "—"}</dd>
        </dl>
        {(s.rr_s as number[]).length > 1 && <LineChart x={(s.rr_s as number[]).map((_, i) => i + 1)} series={[{ label: "RR", values: s.rr_s as number[] }]} xLabel="Beat number" yLabel="RR interval (s)" height={160} />}
        <p className="text-xs text-mute">Educational estimate only; not a clinical heart-rate-variability assessment. Sample rate {fs} S/s.</p>
      </Card>
    );
  }
  return (
    <Card title={`${channel}-specific metrics`}>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {Object.entries(s).map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-mute">{k.replaceAll("_", " ")}</dt><dd className="font-mono">{Array.isArray(v) ? `${v.length} events${v.length ? ` (${v.slice(0, 6).join(", ")}${v.length > 6 ? "…" : ""} s)` : ""}` : typeof v === "number" ? fmt(v) : String(v ?? "—")}</dd></div>
        ))}
      </dl>
    </Card>
  );
}

export default function Analytics() {
  const [source, setSource] = useState<"session" | "live">("session");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [channel, setChannel] = useState("ECG");
  const [steps, setSteps] = useState<Step[]>(PRESETS.ECG);
  const mode = useLive((s) => s.mode);
  useChannels(source === "live" ? [channel] : []);
  const sessions = useQuery({ queryKey: ["sessions", ""], queryFn: () => api<SessionRow[]>("/sessions?limit=100") });
  const session = sessions.data?.find((s) => s.id === sessionId);
  const run = useMutation({
    mutationFn: async () => {
      if (source === "session") return post<Analysis>(`/analytics/sessions/${sessionId}`, { channel, steps });
      const ring = buffers.get(channel);
      if (!ring || ring.size < 64) throw new Error(`Not enough live ${channel} data yet`);
      const samples = Array.from(ring.latest(Math.min(ring.size, ring.fs * 20)));
      const result = await post<Analysis>("/analytics/analyze", { channel, sample_rate: ring.fs, samples, steps });
      return { ...result, raw: samples, sample_rate: ring.fs, unit: ring.unit };
    },
  });
  const d = run.data;
  const fs = d?.sample_rate ?? 1;
  const t = useMemo(() => (d?.raw ?? []).map((_, i) => i / fs), [d, fs]);
  const series = useMemo(() => (d ? [{ label: "raw", values: d.raw ?? [] }, { label: "processed", values: d.filtered }] : []), [d]);
  const spec = useMemo(() => (d ? { x: d.spectrum.f, s: [{ label: "amplitude", values: d.spectrum.amplitude }] } : null), [d]);
  const psd = useMemo(() => (d ? { x: d.psd.f.slice(1), s: [{ label: "PSD", values: d.psd.p.slice(1) }] } : null), [d]);
  const envelope = useMemo(() => (d?.envelope ? [{ label: "raw", values: d.filtered }, { label: "envelope", values: d.envelope }] : null), [d]);

  const channels = source === "session" ? Object.keys(session?.channels ?? {}) : ["ECG", "EEG", "EMG", "EOG", "GSR", "RESP", "PPG", "PCG"];

  return (
    <>
      <PageHeader title="Advanced Signal Analytics" subtitle="Server-side SciPy processing: filters, FFT, Welch PSD, peak detection and signal quality. Invalid cutoffs are rejected for the actual sampling rate." icon={Activity} />
      <Card className="mb-4">
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <div className="space-y-3">
            <Tabs value={source} onChange={setSource} items={[{ value: "session", label: "Recorded session" }, { value: "live", label: "Live snapshot" }]} />
            {source === "session" ? (
              <Select value={sessionId ?? ""} onChange={(e) => { const id = Number(e.target.value) || null; setSessionId(id); const s = sessions.data?.find((x) => x.id === id); const first = Object.keys(s?.channels ?? {})[0]; if (first) { setChannel(first); setSteps(PRESETS[first] ?? []); } }} aria-label="Session">
                <option value="">Choose a recording…</option>
                {sessions.data?.map((s) => <option key={s.id} value={s.id}>#{s.id} {s.name} ({s.mode})</option>)}
              </Select>
            ) : (
              <p className="text-xs text-mute">Uses the last 20 s of the live {mode} stream.</p>
            )}
            <Select value={channel} onChange={(e) => { setChannel(e.target.value); setSteps(PRESETS[e.target.value] ?? []); }} aria-label="Channel">
              {channels.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
            <Button variant="primary" className="w-full" loading={run.isPending} disabled={source === "session" && !sessionId} onClick={() => run.mutate()}>Run analysis</Button>
            {(source === "live" ? mode : session?.mode) === "simulation" && <Badge tone="sim">Simulated source data</Badge>}
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Processing chain (applied in order)</p>
            <StepEditor steps={steps} setSteps={setSteps} />
          </div>
        </div>
      </Card>
      <ErrorNote error={run.error} />
      {!d && !run.isPending && <Empty title="No analysis yet" icon={Activity}>Choose a recording or live channel and run the analysis.</Empty>}
      {d && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title="Raw and processed waveform" className="xl:col-span-2">
            <LineChart x={t} series={series} xLabel="Time (s)" yLabel={`Amplitude (${d.unit ?? ""})`} height={240} />
          </Card>
          <Card title="Statistics and signal quality">
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {Object.entries(d.stats).map(([k, v]) => <div key={k} className="contents"><dt className="text-mute">{k.replaceAll("_", " ")}</dt><dd className="font-mono">{fmt(v)}</dd></div>)}
              <dt className="text-mute">noise σ (estimate)</dt><dd className="font-mono">{fmt(d.noise_sigma)}</dd>
              <dt className="text-mute">quality</dt>
              <dd><Badge tone={d.quality.status === "valid" ? "success" : d.quality.status === "poor" ? "warn" : "danger"}>{d.quality.status}</Badge> {d.quality.issues.join(", ")}</dd>
            </dl>
          </Card>
          <Specific channel={channel} data={d} fs={fs} />
          {spec && <Card title="Amplitude spectrum (FFT)"><LineChart x={spec.x} series={spec.s} xLabel="Frequency (Hz)" yLabel={`Amplitude (${d.unit ?? ""})`} height={200} /></Card>}
          {psd && <Card title="Power spectral density (Welch)"><LineChart x={psd.x} series={psd.s} xLabel="Frequency (Hz)" yLabel="PSD (unit²/Hz)" logY height={200} /></Card>}
          {envelope && <Card title="EMG activation envelope" className="xl:col-span-2"><LineChart x={t.slice(0, d.filtered.length)} series={envelope} xLabel="Time (s)" yLabel={`Amplitude (${d.unit ?? ""})`} height={200} /></Card>}
        </div>
      )}
    </>
  );
}
