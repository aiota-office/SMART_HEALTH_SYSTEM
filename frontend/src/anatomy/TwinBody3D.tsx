/*
 * 3D body digital twin: the procedural teaching body with the kit's sensor points placed on it. Each
 * point shows what the platform is receiving now (hardware, simulated or not connected — never a made-up
 * value). Parts can be inspected, isolated or exploded, and the camera has isometric and orthogonal views.
 */
import { Line, OrbitControls, OrthographicCamera, PerspectiveCamera } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ArrowRight, Box, Eye, EyeOff, Focus, Layers, Loader2, Maximize, Pause, Play, RotateCcw, ScanSearch, Target } from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import * as THREE from "three";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { SPOTS, useSpotStates, type SpotState } from "../components/BodyTwin";
import { useScalar } from "../components/live";
import { Badge, Button, Card, Toggle, cn } from "../components/ui";
import { usePrefs } from "../stores/prefs";
import { byId, LAYERS, ORGANS, type Layer, type OrganId } from "./organs";
import { LabelOverlay, LabelProjector, type BodyLabel } from "./LabelLayer";
import { bodyLabels, ProceduralBody, type LiveDrive } from "./ProceduralBody";
import type { V3 } from "./sources";

/* Sensor points in body coordinates (metres, y up, facing +z, the person's left is +x). */
export const POINTS: Record<string, { at: V3; label: V3; organ: OrganId; short: string }> = {
  brain: { at: [-0.05, 0.86, 0.06], label: [-0.3, 0.95, 0.05], organ: "brain", short: "EEG/EOG" },
  temp: { at: [0.04, 0.8, 0.17], label: [0.32, 0.9, 0.17], organ: "skin", short: "Temp" },
  heart: { at: [0.05, 0.4, 0.09], label: [0.36, 0.5, 0.1], organ: "heart", short: "Heart" },
  breath: { at: [-0.04, 0.3, 0.5], label: [-0.38, 0.36, 0.5], organ: "lungs", short: "Breathing" },
  muscle: { at: [0.265, 0.2, 0.045], label: [0.52, 0.26, 0.05], organ: "muscles", short: "EMG" },
  spo2: { at: [0.324, -0.135, 0.05], label: [0.56, -0.2, 0.05], organ: "circulatory", short: "SpO₂" },
  gsr: { at: [-0.322, -0.12, 0.052], label: [-0.56, -0.2, 0.05], organ: "skin", short: "GSR" },
};

/** Which kit sensors read each part. */
export const ORGAN_SPOTS: Record<OrganId, string[]> = {
  heart: ["heart", "spo2"], brain: ["brain"], eyes: ["brain"], lungs: ["breath"], respiratory: ["breath"], muscles: ["muscle"],
  skin: ["temp", "gsr"], circulatory: ["spo2", "heart"], nervous: ["brain", "gsr"], skeletal: [],
};

const TONE_COLOR = { hw: "#34d399", sim: "#a78bfa", off: "#64748b" } as const;
const TONE_LABEL = { hw: "hardware", sim: "simulated", off: "not connected" } as const;

type ViewId = "front" | "back" | "left" | "right" | "top" | "iso" | "isoBack";
const HOME: V3 = [0, -0.05, 0];
const D = 3.7;
const ISO = D / Math.sqrt(3);
const VIEWS: { id: ViewId; label: string; offset: V3 }[] = [
  { id: "iso", label: "Isometric", offset: [ISO, ISO, ISO] },
  { id: "isoBack", label: "Iso back", offset: [-ISO, ISO, -ISO] },
  { id: "front", label: "Front", offset: [0, 0.1, D] },
  { id: "back", label: "Back", offset: [0, 0.1, -D] },
  { id: "left", label: "Left side", offset: [D, 0.1, 0] },
  { id: "right", label: "Right side", offset: [-D, 0.1, 0] },
  { id: "top", label: "Top", offset: [0, D, 0.001] },
];

interface Shot {
  target: V3;
  offset: V3;
  /** Height of the scene to fit, used by the orthographic camera. */
  span: number;
}

const ON_CANVAS = "border-white/15 bg-black/45 text-slate-100 hover:bg-black/60";

function CameraRig({ controls, shot, nonce }: { controls: React.RefObject<OrbitImpl | null>; shot: Shot; nonce: number }) {
  const { camera, size, invalidate } = useThree();
  useEffect(() => {
    const [tx, ty, tz] = shot.target;
    camera.position.set(tx + shot.offset[0], ty + shot.offset[1], tz + shot.offset[2]);
    if ((camera as THREE.OrthographicCamera).isOrthographicCamera && size.height > 0) {
      // Orthographic: fit `span` metres of the scene into the canvas height.
      (camera as THREE.OrthographicCamera).zoom = size.height / shot.span;
      camera.updateProjectionMatrix();
    }
    controls.current?.target.set(tx, ty, tz);
    controls.current?.update();
    invalidate();
  }, [camera, controls, shot, nonce, invalidate, size.height]);
  return null;
}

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

/** A sensor point: solid dot, a pulsing halo while data arrives, and a leader line to its label. */
function SensorMarker({ id, state, selected, pulse, onPick }: { id: string; state: SpotState; selected: boolean; pulse: boolean; onPick: (id: string) => void }) {
  const p = POINTS[id];
  const halo = useRef<THREE.Mesh>(null);
  const color = TONE_COLOR[state.tone];
  useFrame(({ clock }) => {
    if (!halo.current) return;
    const t = pulse && state.tone !== "off" ? (clock.elapsedTime * 0.8 + id.length * 0.13) % 1 : 0.4;
    halo.current.scale.setScalar(1 + t * 1.1);
    (halo.current.material as THREE.MeshBasicMaterial).opacity = 0.45 * (1 - t);
  });
  return (
    <group>
      <Line points={[p.at, p.label]} color={color} lineWidth={1.2} transparent opacity={0.75} depthTest={false} renderOrder={9} />
      <mesh position={p.at} renderOrder={10} onClick={(e) => { e.stopPropagation(); onPick(id); }}>
        <sphereGeometry args={[selected ? 0.028 : 0.021, 20, 20]} />
        <meshBasicMaterial color={selected ? "#ffffff" : color} depthTest={false} transparent />
      </mesh>
      <mesh ref={halo} position={p.at} renderOrder={9}>
        <sphereGeometry args={[0.024, 20, 20]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.3} />
      </mesh>
    </group>
  );
}

function useDrive(enabled: boolean): React.RefObject<LiveDrive> {
  const drive = useRef<LiveDrive>({ heartRate: null, breathRate: null, emg: null, eog: null });
  const hr = useScalar("heart_rate");
  const rr = useScalar("respiration_rate");
  drive.current.heartRate = enabled && hr.usable ? hr.scalar!.value : null;
  drive.current.breathRate = enabled && rr.usable ? rr.scalar!.value : null;
  return drive;
}

type Inspect = { kind: "spot"; id: string } | { kind: "organ"; id: OrganId } | null;

export default function TwinBody3D() {
  const quality = usePrefs((s) => s.quality);
  const reducedMotion = usePrefs((s) => s.reducedMotion);
  const states = useSpotStates();
  const [visible, setVisible] = useState<Record<Layer, boolean>>({ skin: true, muscular: false, skeletal: true, circulatory: true, respiratory: true, nervous: true });
  const [inspect, setInspect] = useState<Inspect>({ kind: "spot", id: "heart" });
  const [isolate, setIsolate] = useState(false);
  const [exploded, setExploded] = useState(false);
  const [organLabels, setOrganLabels] = useState(false);
  const [sensorLabels, setSensorLabels] = useState(true);
  const [animate, setAnimate] = useState(!reducedMotion);
  const [spin, setSpin] = useState(false);
  const [ortho, setOrtho] = useState(true);
  const [view, setView] = useState<ViewId>("iso");
  const [shot, setShot] = useState<Shot>({ target: HOME, offset: VIEWS[0].offset, span: 2.3 });
  const [nonce, setNonce] = useState(0);
  const [ready, setReady] = useState(false);
  const controls = useRef<OrbitImpl>(null);
  const box = useRef<HTMLDivElement>(null);
  const drive = useDrive(animate);

  const go = (next: Shot) => {
    setShot(next);
    setNonce((n) => n + 1);
  };
  const pickView = (id: ViewId) => {
    setView(id);
    if (id === "iso" || id === "isoBack") setOrtho(true);
    go({ target: HOME, offset: VIEWS.find((v) => v.id === id)!.offset, span: 2.3 });
  };
  const focusOn = (at: V3) => {
    const dir = new THREE.Vector3(...VIEWS.find((v) => v.id === view)!.offset).normalize().multiplyScalar(1.4);
    go({ target: at, offset: [dir.x, dir.y, dir.z], span: 0.75 });
  };

  const selectedOrgan: OrganId | null = inspect?.kind === "organ" ? inspect.id : inspect?.kind === "spot" ? POINTS[inspect.id].organ : null;
  const pickSpot = useCallback((id: string) => setInspect({ kind: "spot", id }), []);
  const pickOrgan = useCallback((id: OrganId) => {
    setInspect({ kind: "organ", id });
    const organ = byId(id);
    if (organ) setVisible((v) => (v[organ.layer] ? v : { ...v, [organ.layer]: true }));
  }, []);

  const labelNodes = useRef(new Map<string, HTMLElement>());
  const labels = useMemo<BodyLabel[]>(() => {
    if (exploded) return [];
    const out = organLabels
      ? bodyLabels({ visible, selected: selectedOrgan, isolate, exploded, labels: true, markers: false, source: null, onSelect: pickOrgan, onPickSource: () => undefined })
      : [];
    if (sensorLabels) {
      for (const sp of SPOTS) {
        const st = states[sp.id];
        out.push({ key: `s-${sp.id}`, text: `${POINTS[sp.id].short} · ${st.value}`, at: POINTS[sp.id].label, color: TONE_COLOR[st.tone], variant: "dot", onClick: () => pickSpot(sp.id) });
      }
    }
    return out;
  }, [exploded, organLabels, sensorLabels, visible, selectedOrgan, isolate, pickOrgan, pickSpot, states]);

  const settings = { low: { dpr: 1, seg: 14, aa: false }, medium: { dpr: 1.5, seg: 24, aa: true }, high: { dpr: 2, seg: 40, aa: true } }[quality];
  const continuous = animate || exploded || spin;
  const spot = inspect?.kind === "spot" ? SPOTS.find((s) => s.id === inspect.id)! : null;
  const organ = inspect?.kind === "organ" ? byId(inspect.id)! : null;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-3">
        <div ref={box} className="relative h-[66vh] min-h-[460px] overflow-hidden rounded-2xl border border-line" style={{ background: "radial-gradient(circle at 50% 40%, #15406f 0%, #0b2346 60%, #081a35 100%)" }}>
          <Canvas
            dpr={[1, settings.dpr]}
            gl={{ antialias: settings.aa, powerPreference: "low-power" }}
            frameloop={continuous ? "always" : "demand"}
            onPointerMissed={() => setInspect(null)}
          >
            {/* Position and zoom are set by CameraRig, not by props, so re-renders never reset the view. */}
            {ortho ? <OrthographicCamera makeDefault near={-20} far={50} /> : <PerspectiveCamera makeDefault fov={35} near={0.02} far={50} />}
            <hemisphereLight args={["#dbeafe", "#1e293b", 0.7]} />
            <directionalLight position={[2, 3, 2.5]} intensity={1.7} />
            <directionalLight position={[-2, 1, -2]} intensity={0.6} color="#7dd3fc" />
            <directionalLight position={[0, -1, 2]} intensity={0.35} />
            <gridHelper args={[3, 30, "#2b6cb0", "#173a63"]} position={[0, -0.97, 0]} />
            <Suspense fallback={null}>
              <ProceduralBody visible={visible} selected={selectedOrgan} isolate={isolate} exploded={exploded} markers={false}
                fadeOthers={false} source={null} segments={settings.seg} drive={drive} onSelect={pickOrgan} />
            </Suspense>
            {!exploded && SPOTS.map((sp) => (
              <SensorMarker key={sp.id} id={sp.id} state={states[sp.id]} selected={inspect?.kind === "spot" && inspect.id === sp.id} pulse={animate} onPick={pickSpot} />
            ))}
            <OrbitControls ref={controls} makeDefault enableDamping={quality !== "low"} autoRotate={spin} autoRotateSpeed={1.2} minDistance={0.25} maxDistance={7} minZoom={60} maxZoom={1600} />
            <CameraRig controls={controls} shot={shot} nonce={nonce + (ortho ? 1000 : 0)} />
            <LabelProjector labels={labels} nodes={labelNodes} />
            <FirstFrame onReady={() => setReady(true)} />
          </Canvas>
          <LabelOverlay labels={labels} nodes={labelNodes} />
          {!ready && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-300">
              <Loader2 className="mr-2 size-5 animate-spin" /> Preparing 3D twin…
            </div>
          )}
          <div className="absolute top-2 left-2 flex max-w-[70%] flex-wrap gap-1.5">
            {VIEWS.map((v) => (
              <Button key={v.id} size="sm" variant={view === v.id ? "primary" : "secondary"} className={view === v.id ? "" : ON_CANVAS} onClick={() => pickView(v.id)}>{v.label}</Button>
            ))}
          </div>
          <div className="absolute top-2 right-2 flex gap-1.5">
            <Button size="sm" className={ON_CANVAS} icon={Box} title="Switch between orthographic (true isometric) and perspective projection" onClick={() => { setOrtho(!ortho); setNonce((n) => n + 1); }}>
              {ortho ? "Orthographic" : "Perspective"}
            </Button>
            <Button size="icon" className={ON_CANVAS} aria-label={spin ? "Stop turntable" : "Turntable"} title={spin ? "Stop turntable" : "Turntable (auto-rotate)"} onClick={() => setSpin(!spin)}>
              {spin ? <Pause className="size-4" /> : <Play className="size-4" />}
            </Button>
            <Button size="icon" className={ON_CANVAS} aria-label="Reset camera" title="Reset camera" onClick={() => pickView(view)}><RotateCcw className="size-4" /></Button>
            <Button size="icon" className={ON_CANVAS} aria-label="Full screen" title="Full screen" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen?.())}><Maximize className="size-4" /></Button>
          </div>
          <div className="absolute bottom-2 left-2 flex flex-wrap items-center gap-3 rounded-lg bg-black/50 px-2.5 py-1.5 text-[11px] text-slate-200">
            {(["hw", "sim", "off"] as const).map((k) => <span key={k} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: TONE_COLOR[k] }} />{TONE_LABEL[k]}</span>)}
            <span className="hidden sm:inline">· Drag to rotate, scroll to zoom, right-drag to pan · Simplified teaching model</span>
          </div>
        </div>
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="size-4 text-accent" />
            {LAYERS.map((l) => (
              <button key={l.id} aria-pressed={visible[l.id]} onClick={() => setVisible({ ...visible, [l.id]: !visible[l.id] })}
                className={cn("flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-sm", visible[l.id] ? "border-accent bg-accent/10 text-accent" : "border-line text-mute")}>
                {visible[l.id] ? <Eye className="size-4" /> : <EyeOff className="size-4" />} {l.label}
              </button>
            ))}
            <Button size="sm" variant="ghost" icon={ScanSearch} onClick={() => setVisible((v) => ({ ...v, skin: !v.skin }))}>{visible.skin ? "X-ray" : "Show skin"}</Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5">
            <Toggle checked={sensorLabels} onChange={setSensorLabels} label="Sensor values" />
            <Toggle checked={organLabels} onChange={setOrganLabels} label="Part names" />
            <Toggle checked={isolate} onChange={setIsolate} label="Isolate selected part" disabled={!selectedOrgan} />
            <Toggle checked={exploded} onChange={setExploded} label="Exploded view" />
            <Toggle checked={animate} onChange={setAnimate} label="Live animation" />
          </div>
        </Card>
      </div>

      <div className="min-w-0 space-y-3">
        {spot ? (
          <Card title={spot.title} icon={spot.icon} actions={<Button size="sm" icon={Focus} onClick={() => focusOn(POINTS[spot.id].at)}>Focus</Button>}>
            <div className="space-y-2 text-sm">
              <p className="font-mono text-2xl font-semibold">{states[spot.id].value}</p>
              <p>
                <Badge tone={states[spot.id].tone === "hw" ? "success" : states[spot.id].tone === "sim" ? "sim" : undefined}>{TONE_LABEL[states[spot.id].tone]}</Badge>{" "}
                <span className="text-mute">{states[spot.id].note}</span>
              </p>
              <p className="text-mute">Board: {spot.board}</p>
              <p>{spot.what}</p>
              <p className="text-mute">Body part: <button className="text-accent hover:underline" onClick={() => pickOrgan(POINTS[spot.id].organ)}>{byId(POINTS[spot.id].organ)?.name}</button></p>
              <Link to={spot.link} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">Open its lab <ArrowRight className="size-3.5" /></Link>
            </div>
          </Card>
        ) : organ ? (
          <Card title={organ.name} icon={Target} actions={<Button size="sm" icon={Focus} onClick={() => focusOn(organ.position)}>Focus</Button>}>
            <div className="space-y-2 text-sm">
              <p>{organ.description}</p>
              <ul className="list-disc space-y-1 pl-5 text-mute">{organ.facts.slice(0, 3).map((f) => <li key={f}>{f}</li>)}</ul>
              <p className="pt-1 text-xs font-semibold tracking-wide text-mute uppercase">Kit sensors on this part</p>
              {ORGAN_SPOTS[organ.id].length ? (
                <ul className="space-y-1">
                  {ORGAN_SPOTS[organ.id].map((id) => {
                    const sp = SPOTS.find((s) => s.id === id)!;
                    return (
                      <li key={id}>
                        <button onClick={() => pickSpot(id)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-hover">
                          <span className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: TONE_COLOR[states[id].tone] }} />{sp.title}</span>
                          <span className="text-mute">{states[id].value}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="text-mute">No sensor in the kit measures this part directly.</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" onClick={() => setIsolate(!isolate)}>{isolate ? "Show all parts" : "Isolate this part"}</Button>
                {organ.experiments.slice(0, 2).map((c) => <Link key={c} to={`/experiments/${c}`} className="inline-flex min-h-9 items-center rounded-xl border border-line px-3 text-xs hover:bg-hover">{c.toUpperCase()} experiment</Link>)}
              </div>
            </div>
          </Card>
        ) : (
          <Card title="Inspect">
            <p className="text-sm text-mute">Click a sensor point or any body part. Turn off Skin (X-ray) to reach the organs, or use the exploded view to pull the systems apart.</p>
          </Card>
        )}
        <Card title="Sensors">
          <ul className="space-y-1 text-sm">
            {SPOTS.map((s) => (
              <li key={s.id}>
                <button onClick={() => { pickSpot(s.id); focusOn(POINTS[s.id].at); }}
                  className={cn("flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-hover", inspect?.kind === "spot" && inspect.id === s.id && "bg-accent/10")}>
                  <span className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: TONE_COLOR[states[s.id].tone] }} />{s.title}</span>
                  <span className="text-mute">{states[s.id].value}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Body parts">
          <div className="flex flex-wrap gap-1.5">
            {ORGANS.map((o) => (
              <button key={o.id} onClick={() => { pickOrgan(o.id); focusOn(o.position); }}
                className={cn("min-h-9 rounded-lg border px-2.5 text-xs", selectedOrgan === o.id ? "border-accent bg-accent/10 text-accent" : "border-line text-mute hover:text-ink")}>
                {o.name}
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
