import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useMutation } from "@tanstack/react-query";
import { Activity, BrainCircuit, Expand, Eye, EyeOff, Focus, Layers, Loader2, MapPin, Maximize, RotateCcw, Search, ShieldAlert, Tag, Target, X } from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { Waveform } from "../charts/Waveform";
import { useScalar } from "../components/live";
import { Badge, Button, Card, Input, Note, PageHeader, Toggle } from "../components/ui";
import { post } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { buffers, useChannels, useLive } from "../stores/live";
import { usePrefs } from "../stores/prefs";
import { toast } from "../stores/toast";
import { GlbBody, hasImportedModel } from "./GlbBody";
import { byId, LAYERS, ORGANS, WHOLE_BODY, type Layer, type OrganId } from "./organs";
import { LabelOverlay, LabelProjector } from "./LabelLayer";
import { bodyLabels, ProceduralBody, type LiveDrive } from "./ProceduralBody";
import { SOURCES, sourceById, type SourceInfo, type V3 } from "./sources";
import { channelColor } from "../charts/colors";

type View = "front" | "back" | "left" | "right";
const VIEWS: Record<View, V3> = { front: [0, 0.1, 3.7], back: [0, 0.1, -3.7], left: [-3.7, 0.1, 0], right: [3.7, 0.1, 0] };
const HOME: V3 = [0, -0.05, 0];
/** Buttons drawn over the dark 3D canvas keep light text in both themes. */
/** Source colour for the page around the viewer (theme-aware); the 3D scene keeps the bright source.color. */
const uiColor = (s: { id: string; color: string }) => channelColor(s.id) ?? s.color;
const ON_CANVAS = "border-white/15 bg-black/45 text-slate-100 hover:bg-black/60";

interface Shot {
  target: V3;
  offset: V3;
}

function CameraRig({ controls, shot, nonce }: { controls: React.RefObject<OrbitImpl | null>; shot: Shot; nonce: number }) {
  const { camera, invalidate } = useThree();
  useEffect(() => {
    const [tx, ty, tz] = shot.target;
    camera.position.set(tx + shot.offset[0], ty + shot.offset[1], tz + shot.offset[2]);
    controls.current?.target.set(tx, ty, tz);
    controls.current?.update();
    invalidate();
  }, [camera, controls, shot, nonce, invalidate]);
  return null;
}

/** Reports the first drawn frame so the page can hide its loading overlay. */
function FirstFrame({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (!done.current) {
      done.current = true;
      onReady();
    }
  });
  return null;
}

/** Converts live data into gentle, illustrative animation drivers (never a reconstruction). */
function useLiveDrive(enabled: boolean): React.RefObject<LiveDrive> {
  const drive = useRef<LiveDrive>({ heartRate: null, breathRate: null, emg: null, eog: null });
  const hr = useScalar("heart_rate");
  const rr = useScalar("respiration_rate");
  useChannels(enabled ? ["EMG", "EOG"] : []);
  drive.current.heartRate = enabled && hr.usable ? hr.scalar!.value : null;
  drive.current.breathRate = enabled && rr.usable ? rr.scalar!.value : null;
  useEffect(() => {
    if (!enabled) {
      drive.current.emg = drive.current.eog = null;
      return;
    }
    let peak = 1e-6;
    const t = setInterval(() => {
      const emg = buffers.get("EMG");
      if (emg && emg.size > emg.fs) {
        const w = emg.latest(emg.fs * 0.25);
        const mean = w.reduce((a, b) => a + b, 0) / w.length;
        const rms = Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / w.length);
        peak = Math.max(rms, peak * 0.995);
        drive.current.emg = Math.min(1, rms / peak);
      } else drive.current.emg = null;
      const eog = buffers.get("EOG");
      if (eog && eog.size > eog.fs * 2) {
        const w = eog.latest(eog.fs * 6);
        const sorted = Float32Array.from(w).sort();
        const lo = sorted[Math.floor(sorted.length * 0.05)];
        const hi = sorted[Math.floor(sorted.length * 0.95)];
        const n = Math.round(eog.fs * 0.2);
        const last = w.slice(-n).reduce((a, b) => a + b, 0) / n;
        drive.current.eog = hi > lo ? Math.max(-1, Math.min(1, ((last - lo) / (hi - lo)) * 2 - 1)) : 0;
      } else drive.current.eog = null;
    }, 100);
    return () => clearInterval(t);
  }, [enabled]);
  return drive;
}

const LAYERS_FOR_REGION: Record<string, Layer> = {
  heart: "circulatory", circulatory: "circulatory", arm_artery_l: "circulatory", brain: "nervous", eyes: "nervous",
  lungs: "respiratory", airways: "respiratory", muscles: "muscular", forearm_l: "muscular", upperarm_l: "skin",
  hand_l: "skin", hand_r: "skin", head: "skin",
};

function SourcePanel({ source, onClose }: { source: SourceInfo; onClose: () => void }) {
  const mode = useLive((s) => s.mode);
  return (
    <Card
      title={<span className="flex items-center gap-2"><span className="size-3 rounded-full" style={{ background: uiColor(source) }} />{source.name} — {source.full}</span>}
      actions={<Button size="icon" variant="ghost" aria-label="Clear source" onClick={onClose}><X className="size-4" /></Button>}
    >
      <div className="space-y-3 text-sm">
        <p><span className="font-medium">Measures: </span>{source.measures}</p>
        <p className="text-mute">{source.origin}</p>
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold tracking-wide text-mute uppercase"><Target className="size-3" /> Body parts highlighted</p>
          <ul className="list-disc space-y-0.5 pl-5">{source.bodyParts.map((b) => <li key={b}>{b}</li>)}</ul>
        </div>
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold tracking-wide text-mute uppercase"><MapPin className="size-3" /> Sensor placement</p>
          <ul className="space-y-0.5">{source.placements.map((p) => <li key={p.label} className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: p.kind === "reference" ? "#9ca3af" : source.color }} />{p.label}</li>)}</ul>
          <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-mute">{source.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        </div>
        <p><span className="font-medium">Hardware: </span>{source.hardware}{" "}
          {source.status === "procured" ? <Badge tone="success">procured</Badge> : <Badge tone="sim">simulation only</Badge>}
        </p>
        <p><span className="font-medium">Signal: </span>{source.signal}</p>
        {source.note && <Note>{source.note}</Note>}
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold tracking-wide text-mute uppercase"><Activity className="size-3" /> Live {source.channel} ({mode})</p>
          <Waveform channel={source.channel} seconds={source.window} height={110} />
        </div>
        <div className="flex flex-wrap gap-2">
          {source.page && <Link to={source.page} className="inline-flex min-h-10 items-center rounded-xl bg-accent px-3 text-sm font-medium text-on-accent">Open live temperature experiment</Link>}
          {source.lab && <Link to={source.lab} className="inline-flex min-h-10 items-center rounded-xl bg-accent px-3 text-sm font-medium text-on-accent">Open live hardware lab</Link>}
          <Link to={`/experiments/${source.experiment}`} className={source.page ? "inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm" : "inline-flex min-h-10 items-center rounded-xl bg-accent px-3 text-sm font-medium text-on-accent"}>Experiment guide</Link>
          <Link to={`/oscilloscope?channel=${source.channel}`} className="inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm">Oscilloscope</Link>
        </div>
        {["ECG", "EEG", "EMG", "EOG", "GSR", "BIOZ"].includes(source.id) && (
          <p className="flex gap-1.5 text-xs text-warn"><ShieldAlert className="size-4 shrink-0" />Electrodes on a person need isolated, safety-checked hardware.</p>
        )}
      </div>
    </Card>
  );
}

export default function AnatomyPage() {
  const quality = usePrefs((s) => s.quality);
  const reducedMotion = usePrefs((s) => s.reducedMotion);
  const user = useAuth((s) => s.user);
  const mode = useLive((s) => s.mode);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const source = sourceById(params.get("source")) ?? null;
  const [visible, setVisible] = useState<Record<Layer, boolean>>({ skin: true, muscular: false, skeletal: true, circulatory: true, respiratory: true, nervous: true });
  const [selected, setSelected] = useState<OrganId | null>(null);
  const [isolate, setIsolate] = useState(false);
  const [exploded, setExploded] = useState(false);
  const [labels, setLabels] = useState(true);
  const [markers, setMarkers] = useState(true);
  const [fadeOthers, setFadeOthers] = useState(true);
  const [animate, setAnimate] = useState(!reducedMotion);
  const [view, setView] = useState<View>("front");
  const [shot, setShot] = useState<Shot>({ target: HOME, offset: VIEWS.front });
  const [nonce, setNonce] = useState(0);
  const [search, setSearch] = useState("");
  const [glbAvailable, setGlbAvailable] = useState(false);
  const [useGlb, setUseGlb] = useState(false);
  const [ready, setReady] = useState(false);
  const controls = useRef<OrbitImpl>(null);
  const box = useRef<HTMLDivElement>(null);
  const explored = useRef(new Set<string>());
  const drive = useLiveDrive(animate);
  const award = useMutation({ mutationFn: (organ: string) => post<{ xp_gained: number }>("/learning/anatomy", { organ }), onSuccess: (r) => r.xp_gained && toast(`+${r.xp_gained} XP for exploring`, "success"), onError: () => undefined });

  useEffect(() => { void hasImportedModel().then(setGlbAvailable); }, []);

  const go = (next: Shot) => {
    setShot(next);
    setNonce((n) => n + 1);
  };

  // Selecting a source frames it and makes sure the layers it highlights are visible.
  useEffect(() => {
    if (!source) return;
    setExploded(false);
    setVisible((v) => {
      const next = { ...v };
      for (const r of source.regions) if (LAYERS_FOR_REGION[r]) next[LAYERS_FOR_REGION[r]] = true;
      return next;
    });
    go(source.camera);
  }, [source]);

  const pickSource = useCallback((id: string | null) => {
    setParams(id ? { source: id } : {}, { replace: true });
    if (!id) go({ target: HOME, offset: VIEWS[view] });
  }, [setParams, view]);

  const select = useCallback((id: OrganId) => {
    setSelected(id);
    const organ = byId(id);
    if (organ) setVisible((v) => (v[organ.layer] ? v : { ...v, [organ.layer]: true }));
    if (can(user, "learn") && !explored.current.has(id)) {
      explored.current.add(id);
      award.mutate(id);
    }
  }, [user, award]);

  /** Body hotspots: sources with a live experiment page open it; others are highlighted on the body. */
  const hotspot = useCallback((id: string) => {
    const page = sourceById(id)?.page;
    if (page) navigate(page);
    else pickSource(id);
  }, [navigate, pickSource]);
  const info = selected ? byId(selected) : null;
  const matches = useMemo(() => {
    const q = search.toLowerCase();
    if (!q) return [];
    return [
      ...SOURCES.filter((s) => `${s.id} ${s.full} ${s.bodyParts.join(" ")}`.toLowerCase().includes(q)).map((s) => ({ key: `s-${s.id}`, label: `${s.id} — ${s.full}`, run: () => pickSource(s.id) })),
      ...ORGANS.filter((o) => o.name.toLowerCase().includes(q)).map((o) => ({ key: `o-${o.id}`, label: o.name, run: () => { select(o.id); go({ target: o.position, offset: [0, 0.05, 1.3] }); } })),
    ];
  }, [search, pickSource, select]);
  const labelNodes = useRef(new Map<string, HTMLElement>());
  const screenLabels = useMemo(
    () => (useGlb ? [] : bodyLabels({ visible, selected, isolate, exploded, labels, markers, source, onSelect: select, onPickSource: hotspot })),
    [useGlb, visible, selected, isolate, exploded, labels, markers, source, select, hotspot],
  );
  const settings = { low: { dpr: 1, seg: 14, aa: false }, medium: { dpr: 1.5, seg: 24, aa: true }, high: { dpr: 2, seg: 40, aa: true } }[quality];
  // Continuous rendering only while something moves; otherwise frames are drawn on demand.
  const continuous = animate || exploded || !!source;

  return (
    <>
      <PageHeader
        title="Interactive 3D Human Anatomy"
        subtitle="Choose a measurement source to see which body parts it measures and where the sensor goes, or tap any body part."
        icon={BrainCircuit}
        actions={<Badge tone="warn" title="Procedural geometry built for teaching">Simplified educational model — not anatomically exact</Badge>}
      />
      <Card className="mb-4" title="Sources" icon={Activity} actions={source && <Button size="sm" variant="ghost" icon={X} onClick={() => pickSource(null)}>Clear</Button>}>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Measurement source">
          {SOURCES.map((s) => {
            const on = source?.id === s.id;
            return (
              <button
                key={s.id}
                role="radio"
                aria-checked={on}
                title={s.full}
                onClick={() => pickSource(on ? null : s.id)}
                className="flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors"
                style={on ? { borderColor: uiColor(s), background: `color-mix(in srgb, ${uiColor(s)} 10%, transparent)`, color: uiColor(s) } : undefined}
              >
                <span className="size-2.5 rounded-full" style={{ background: uiColor(s) }} />
                {s.id}
                {s.status === "simulation" && <span className="text-[10px] font-normal text-mute">sim</span>}
              </button>
            );
          })}
        </div>
      </Card>
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="space-y-3">
          <div ref={box} className="relative h-[64vh] min-h-[400px] overflow-hidden rounded-2xl border border-line"
            style={{ background: "var(--viewport)" }}>
            <Canvas
              dpr={[1, settings.dpr]}
              gl={{ antialias: settings.aa, powerPreference: "low-power" }}
              camera={{ position: VIEWS.front, fov: 35, near: 0.02, far: 50 }}
              frameloop={continuous ? "always" : "demand"}
              onPointerMissed={() => setSelected(null)}
            >
              <hemisphereLight args={["#dbeafe", "#1e293b", 0.7]} />
              <directionalLight position={[2, 3, 2.5]} intensity={1.7} />
              <directionalLight position={[-2, 1, -2]} intensity={0.6} color="#7dd3fc" />
              <directionalLight position={[0, -1, 2]} intensity={0.35} />
              <Suspense fallback={null}>
                {useGlb ? (
                  <GlbBody selected={selected} highlight={source?.organs ?? []} glow={source?.color ?? "#22d3ee"} onSelect={select} />
                ) : (
                  <ProceduralBody
                    visible={visible} selected={selected} isolate={isolate} exploded={exploded} markers={markers}
                    fadeOthers={fadeOthers} source={source} segments={settings.seg} drive={drive} onSelect={select}
                  />
                )}
              </Suspense>
              <OrbitControls ref={controls} makeDefault enableDamping={quality !== "low"} minDistance={0.25} maxDistance={6} />
              <CameraRig controls={controls} shot={shot} nonce={nonce} />
              <LabelProjector labels={screenLabels} nodes={labelNodes} />
              <FirstFrame onReady={() => setReady(true)} />
            </Canvas>
            <LabelOverlay labels={screenLabels} nodes={labelNodes} />
            {!ready && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-mute">
                <Loader2 className="mr-2 size-5 animate-spin" /> Preparing 3D view…
              </div>
            )}
            <div className="absolute top-2 left-2 flex flex-wrap gap-1.5">
              {(Object.keys(VIEWS) as View[]).map((v) => <Button key={v} size="sm" variant={view === v && !source ? "primary" : "secondary"} onClick={() => { setView(v); go({ target: HOME, offset: VIEWS[v] }); }} className={view === v && !source ? "capitalize" : `capitalize ${ON_CANVAS}`}>{v}</Button>)}
            </div>
            <div className="absolute top-2 right-2 flex gap-1.5">
              <Button size="icon" className={ON_CANVAS} aria-label="Reset camera" title="Reset camera" onClick={() => { setView("front"); go(source ? source.camera : { target: HOME, offset: VIEWS.front }); }}><RotateCcw className="size-4" /></Button>
              <Button size="icon" className={ON_CANVAS} aria-label="Full screen" title="Full screen" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.())}><Maximize className="size-4" /></Button>
            </div>
            {source && (
              <div className="absolute bottom-10 left-2 rounded-xl border bg-[#0b1428]/85 px-3 py-2 text-xs text-slate-100" style={{ borderColor: source.color }}>
                <span className="font-semibold" style={{ color: source.color }}>{source.id}</span> highlights: {source.bodyParts.join(" · ")}
              </div>
            )}
            <p className="absolute bottom-2 left-2 rounded-lg bg-black/50 px-2 py-1 text-[11px] text-slate-200">
              Drag to rotate · pinch or scroll to zoom · two fingers or right-drag to pan. Motion is an educational illustration.
            </p>
          </div>
          <Card>
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="size-4 text-accent" />
              {LAYERS.map((l) => (
                <button key={l.id} aria-pressed={visible[l.id]} onClick={() => setVisible({ ...visible, [l.id]: !visible[l.id] })}
                  className={`flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-sm ${visible[l.id] ? "border-accent bg-accent/10 text-accent" : "border-line text-mute"}`}>
                  {visible[l.id] ? <Eye className="size-4" /> : <EyeOff className="size-4" />} {l.label}
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-5">
              <Toggle checked={fadeOthers} onChange={setFadeOthers} label="Fade parts the source does not use" disabled={!source} />
              <Toggle checked={markers} onChange={setMarkers} label="Sensor placement markers" />
              <Toggle checked={isolate} onChange={setIsolate} label="Isolate selection" disabled={!selected} />
              <Toggle checked={exploded} onChange={setExploded} label="Exploded view" />
              <Toggle checked={labels} onChange={setLabels} label="Labels" />
              <Toggle checked={animate} onChange={setAnimate} label="Live animation" />
              {glbAvailable && <Toggle checked={useGlb} onChange={setUseGlb} label="Imported GLB model" />}
            </div>
          </Card>
        </div>
        <div className="space-y-3">
          <Card>
            <div className="relative">
              <Search className="pointer-events-none absolute top-3.5 left-3 size-4 text-mute" />
              <Input className="pl-9" placeholder="Search sources or organs (e.g. EEG, lungs)" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search sources or organs" />
            </div>
            {matches.length > 0 && (
              <ul className="mt-2 space-y-1">{matches.map((m) => <li key={m.key}><button className="min-h-10 w-full rounded-lg px-2 text-left text-sm hover:bg-hover" onClick={() => { m.run(); setSearch(""); }}>{m.label}</button></li>)}</ul>
            )}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {ORGANS.map((o) => <button key={o.id} onClick={() => select(o.id)} className={`min-h-9 rounded-lg border px-2.5 text-xs ${selected === o.id ? "border-accent text-accent" : "border-line text-mute"}`}>{o.name}</button>)}
            </div>
          </Card>
          {source && <SourcePanel source={source} onClose={() => pickSource(null)} />}
          {info ? (
            <Card title={info.name} icon={Target} actions={<Button size="sm" icon={Focus} onClick={() => go({ target: info.position, offset: [0, 0.05, 1.3] })}>Focus</Button>}>
              <p className="text-sm">{info.description}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-mute">{info.facts.map((f) => <li key={f}>{f}</li>)}</ul>
              <p className="mt-3 mb-1 flex items-center gap-1 text-xs font-semibold tracking-wide text-mute uppercase"><Tag className="size-3" /> Sources for this part</p>
              <div className="flex flex-wrap gap-1.5">
                {SOURCES.filter((s) => s.organs.includes(info.id)).map((s) => (
                  <button key={s.id} onClick={() => pickSource(s.id)} className="min-h-9 rounded-lg border px-2.5 text-xs" style={{ borderColor: uiColor(s), color: uiColor(s) }}>{s.id}</button>
                ))}
              </div>
              <ul className="mt-2 space-y-1 text-sm">{info.sensors.map((s) => <li key={s.name}><span className="font-medium">{s.name}</span> <span className="text-mute">— {s.note}</span></li>)}</ul>
              {SOURCES.filter((s) => s.page && s.organs.includes(info.id)).map((s) => (
                <Link key={s.id} to={s.page!} className="mt-2 inline-flex min-h-10 items-center rounded-xl bg-accent px-3 text-sm font-medium text-on-accent">Open live {s.full.toLowerCase()} experiment</Link>
              ))}
              <p className="mt-3 mb-1 text-xs font-semibold tracking-wide text-mute uppercase">Experiments</p>
              <div className="flex flex-wrap gap-2">{info.experiments.map((c) => <Link key={c} to={`/experiments/${c}`} className="inline-flex min-h-10 items-center rounded-xl bg-accent px-3 text-sm font-medium text-on-accent">Open {c.toUpperCase()} experiment</Link>)}</div>
              <div className="mt-3 flex gap-2">
                <Button size="sm" icon={Expand} onClick={() => setIsolate(!isolate)}>{isolate ? "Show all" : "Isolate"}</Button>
              </div>
            </Card>
          ) : !source && (
            <Card title="Explore">
              <p className="text-sm text-mute">Pick a source above (ECG, EEG, EMG…) or tap a coloured source dot or a body part in the 3D view.</p>
            </Card>
          )}
          <Card title={WHOLE_BODY.name}>
            <ul className="space-y-2 text-sm">{WHOLE_BODY.items.map((i) => <li key={i.name}><Link to={`/experiments/${i.experiment}`} className="text-accent underline">{i.name}</Link> <span className="text-mute">— {i.note}</span></li>)}</ul>
          </Card>
          <Note tone={mode === "simulation" ? "sim" : "info"}>
            {animate
              ? `The heart and lungs move at the ${mode === "simulation" ? "simulated" : "measured"} heart and breathing rates when a valid reading exists, otherwise they stay still. Muscle colour follows the normalised EMG envelope and the eyes follow relative EOG. This illustrates timing only and does not reconstruct real organ motion.`
              : "Live animation is off."}
          </Note>
        </div>
      </div>
    </>
  );
}
