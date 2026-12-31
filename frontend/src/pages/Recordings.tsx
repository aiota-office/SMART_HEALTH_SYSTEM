import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileDown, GitCompare, Pause, Play, Trash2, Video } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LineChart } from "../charts/LineChart";
import { RecordingControls } from "../components/live";
import { Badge, Button, Card, Empty, Input, Loading, Note, PageHeader, Select, Textarea } from "../components/ui";
import { api, del, download, patch } from "../services/api";
import { useAuth } from "../stores/auth";
import { toast } from "../stores/toast";
import type { ExperimentSummary, SessionRow } from "../types";

interface Wave { sample_rate: number; unit: string; start_s: number; total_s: number; samples: number[] }

function Player({ session }: { session: SessionRow }) {
  const channels = Object.keys(session.channels);
  const [channel, setChannel] = useState(channels[0] ?? "");
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const wave = useQuery({ queryKey: ["wave", session.id, channel], enabled: !!channel, queryFn: () => api<Wave>(`/waveforms/${session.id}/${channel}?duration_s=120`) });
  const frame = useRef(0);
  const total = wave.data ? wave.data.samples.length / wave.data.sample_rate : 0;
  const view = 5;

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const step = (now: number) => {
      setPos((p) => {
        const next = p + ((now - last) / 1000) * speed;
        if (next >= total) { setPlaying(false); return total; }
        return next;
      });
      last = now;
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [playing, speed, total]);

  // Re-slice at ~10 Hz rather than every frame to keep playback cheap on the Pi.
  const tick = Math.floor(pos * 10);
  const { x, s } = useMemo(() => {
    if (!wave.data) return { x: [] as number[], s: [] as { label: string; values: number[] }[] };
    const fs = wave.data.sample_rate;
    const end = Math.max(Math.round((tick / 10) * fs), Math.round(view * fs));
    const start = Math.max(0, end - Math.round(view * fs));
    const part = wave.data.samples.slice(start, end);
    return { x: part.map((_, i) => (start + i) / fs), s: [{ label: channel, values: part }] };
  }, [wave.data, tick, channel]);

  if (!channels.length) return <p className="text-sm text-mute">This session has no waveform data.</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-28" value={channel} onChange={(e) => { setChannel(e.target.value); setPos(0); }} aria-label="Channel">{channels.map((c) => <option key={c}>{c}</option>)}</Select>
        <Button icon={playing ? Pause : Play} onClick={() => { if (pos >= total) setPos(0); setPlaying(!playing); }}>{playing ? "Pause" : "Play"}</Button>
        <Select className="w-24" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed">{[0.25, 0.5, 1, 2, 4].map((v) => <option key={v} value={v}>{v}×</option>)}</Select>
        <input type="range" className="min-w-40 flex-1" min={0} max={total || 1} step={0.05} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Playback position" />
        <span className="font-mono text-xs">{pos.toFixed(1)} / {total.toFixed(1)} s</span>
      </div>
      {wave.data && <LineChart x={x} series={s} xLabel="Time (s)" yLabel={`${channel} (${wave.data.unit})`} height={220} />}
      {wave.data && wave.data.total_s > 120 && <p className="text-xs text-mute">Playback covers the first 120 s; download the full raw data below.</p>}
    </div>
  );
}

function Compare({ sessions }: { sessions: SessionRow[] }) {
  const [a, setA] = useState(sessions[0]?.id ?? 0);
  const [b, setB] = useState(sessions[1]?.id ?? 0);
  const [channel, setChannel] = useState("ECG");
  const fetchWave = (id: number) => api<Wave>(`/waveforms/${id}/${channel}?duration_s=10`);
  const wa = useQuery({ queryKey: ["cmp", a, channel], enabled: !!a, queryFn: () => fetchWave(a), retry: false });
  const wb = useQuery({ queryKey: ["cmp", b, channel], enabled: !!b, queryFn: () => fetchWave(b), retry: false });
  const data = useMemo(() => {
    if (!wa.data || !wb.data || wa.data.sample_rate !== wb.data.sample_rate) return null;
    const n = Math.min(wa.data.samples.length, wb.data.samples.length);
    return { x: Array.from({ length: n }, (_, i) => i / wa.data!.sample_rate), s: [{ label: `#${a}`, values: wa.data.samples.slice(0, n) }, { label: `#${b}`, values: wb.data.samples.slice(0, n) }] };
  }, [wa.data, wb.data, a, b]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {[[a, setA], [b, setB]].map(([v, set], i) => (
          <Select key={i} className="max-w-64" value={v as number} onChange={(e) => (set as (n: number) => void)(Number(e.target.value))} aria-label={`Session ${i + 1}`}>
            {sessions.map((s) => <option key={s.id} value={s.id}>#{s.id} {s.name} ({s.mode})</option>)}
          </Select>
        ))}
        <Select className="w-28" value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel">{["ECG", "EEG", "EMG", "EOG", "PPG", "RESP", "GSR", "PCG"].map((c) => <option key={c}>{c}</option>)}</Select>
      </div>
      {data ? <LineChart x={data.x} series={data.s} xLabel="Time from start (s)" yLabel={channel} height={240} /> : <p className="text-sm text-mute">{wa.error || wb.error ? `Both sessions need ${channel} data.` : wa.data && wb.data ? "Sampling rates differ; cannot overlay." : "Loading…"}</p>}
    </div>
  );
}

export default function Recordings() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [experiment, setExperiment] = useState("");
  const [comparing, setComparing] = useState(false);
  const user = useAuth((s) => s.user);
  const qc = useQueryClient();
  const selectedId = Number(params.get("session")) || null;
  const sessions = useQuery({ queryKey: ["sessions", q, experiment], queryFn: () => api<SessionRow[]>(`/sessions?limit=100&q=${encodeURIComponent(q)}&experiment=${experiment}`) });
  const experiments = useQuery({ queryKey: ["experiments"], queryFn: () => api<ExperimentSummary[]>("/experiments") });
  const storage = useQuery({ queryKey: ["storage"], queryFn: () => api<{ used_bytes: number; limit_bytes: number }>("/sessions/storage") });
  const selected = sessions.data?.find((s) => s.id === selectedId);
  const [edit, setEdit] = useState({ name: "", notes: "" });
  useEffect(() => { if (selected) setEdit({ name: selected.name, notes: selected.notes }); }, [selected]);
  const save = useMutation({ mutationFn: () => patch(`/sessions/${selectedId}`, edit), onSuccess: () => { toast("Session updated", "success"); void qc.invalidateQueries({ queryKey: ["sessions"] }); } });
  const remove = useMutation({
    mutationFn: (id: number) => del(`/sessions/${id}`),
    onSuccess: () => { toast("Session deleted", "success"); setParams({}); void qc.invalidateQueries({ queryKey: ["sessions"] }); void qc.invalidateQueries({ queryKey: ["storage"] }); },
  });

  return (
    <>
      <PageHeader title="Data Recording and Playback" subtitle="Waveforms are stored raw in compressed chunks. Recordings never mix simulated and hardware data." icon={Video}
        actions={<><RecordingControls /><Button icon={GitCompare} variant={comparing ? "primary" : "secondary"} onClick={() => setComparing(!comparing)} disabled={(sessions.data?.length ?? 0) < 2}>Compare</Button></>} />
      {storage.data && (
        <div className="mb-4">
          <div className="mb-1 flex justify-between text-xs text-mute"><span>Waveform storage</span><span>{(storage.data.used_bytes / 1e6).toFixed(1)} MB of {(storage.data.limit_bytes / 1e6).toFixed(0)} MB</span></div>
          <div className="h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-accent" style={{ width: `${Math.min(100, (100 * storage.data.used_bytes) / storage.data.limit_bytes)}%` }} /></div>
        </div>
      )}
      {comparing && sessions.data && <Card title="Compare sessions" className="mb-4"><Compare sessions={sessions.data} /></Card>}
      <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
        <Card title="Sessions">
          <div className="mb-3 flex gap-2">
            <Input placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search sessions" />
            <Select className="w-36" value={experiment} onChange={(e) => setExperiment(e.target.value)} aria-label="Filter by experiment">
              <option value="">All</option>
              {experiments.data?.map((e) => <option key={e.code} value={e.code}>{e.code.toUpperCase()}</option>)}
            </Select>
          </div>
          {sessions.isLoading ? <Loading /> : sessions.data?.length ? (
            <ul className="max-h-[60vh] space-y-1 overflow-y-auto">
              {sessions.data.map((s) => (
                <li key={s.id}>
                  <button onClick={() => setParams({ session: String(s.id) })} className={`w-full rounded-xl border px-3 py-2 text-left ${s.id === selectedId ? "border-accent bg-accent/10" : "border-transparent hover:bg-hover"}`}>
                    <p className="truncate text-sm font-medium">#{s.id} {s.name}</p>
                    <p className="flex items-center gap-2 text-xs text-mute">
                      <Badge tone={s.mode === "simulation" ? "sim" : "success"}>{s.mode}</Badge>
                      {new Date(s.started_at).toLocaleString()} · {s.duration_s.toFixed(0)} s
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          ) : <Empty icon={Video} title="No recordings">Start a recording from any live view.</Empty>}
        </Card>
        {selected ? (
          <div className="space-y-4">
            <Card title={`Session #${selected.id}`} actions={<Badge tone={selected.mode === "simulation" ? "sim" : "success"}>{selected.mode === "simulation" ? "Simulated data" : "Hardware data"}</Badge>}>
              <Player session={selected} />
            </Card>
            <Card title="Details">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-mute">Name<Input value={edit.name} maxLength={160} onChange={(e) => setEdit({ ...edit, name: e.target.value })} disabled={selected.user_id !== user?.id} /></label>
                <div className="text-sm">
                  <p>Experiment: {selected.experiment_code || "free recording"}</p>
                  <p>Channels: {Object.entries(selected.channels).map(([c, i]) => `${c} (${i.fs} S/s, ${i.unit})`).join(", ") || "none"}</p>
                  <p>Device: {selected.device_uid || (selected.mode === "simulation" ? "software simulator" : "—")}</p>
                </div>
              </div>
              <label className="mt-3 block text-xs text-mute">Notes<Textarea value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} disabled={selected.user_id !== user?.id} /></label>
              {selected.summary.scalars && (
                <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                  {Object.entries(selected.summary.scalars).map(([k, v]) => <li key={k}>{k}: mean {v.mean.toFixed(1)} {v.unit} (range {v.min.toFixed(1)}–{v.max.toFixed(1)})</li>)}
                </ul>
              )}
              {selected.observations && <pre className="mt-3 rounded-xl bg-bg-2 p-3 text-sm whitespace-pre-wrap">{selected.observations}</pre>}
              {selected.faculty_remarks && <Note>Faculty remarks: {selected.faculty_remarks}{selected.grade !== null ? ` · grade ${selected.grade}` : ""}</Note>}
              <div className="mt-3 flex flex-wrap gap-2">
                {selected.user_id === user?.id && <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}
                <Button icon={FileDown} onClick={() => download(`/reports/${selected.id}.csv`, "session.csv")}>Raw data (CSV)</Button>
                <Button onClick={() => download(`/reports/${selected.id}.json`, "session.json")}>JSON</Button>
                <Button onClick={() => download(`/reports/${selected.id}.pdf`, "session.pdf")}>PDF report</Button>
                <Button variant="danger" icon={Trash2} className="ml-auto" loading={remove.isPending} onClick={() => window.confirm(`Delete session #${selected.id} and all its waveform data? This cannot be undone.`) && remove.mutate(selected.id)}>Delete</Button>
              </div>
            </Card>
          </div>
        ) : <Card><Empty icon={Play} title="Select a session">Choose a recording to replay, rename, annotate or export.</Empty></Card>}
      </div>
    </>
  );
}
