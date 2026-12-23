/*
 * An original procedural human body built from lathed and swept shapes. It is a teaching aid:
 * proportions follow an average adult, but shapes are simplified and NOT anatomically exact.
 * Coordinates: metres, y up, body faces +z, the person's left side is +x. All motion is illustrative.
 */
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { createContext, useContext, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Layer, OrganId } from "./organs";
import type { BodyLabel } from "./LabelLayer";
import { SOURCES, type Placement, type SourceInfo, type V3 } from "./sources";

export interface LiveDrive {
  heartRate: number | null;
  breathRate: number | null;
  emg: number | null; // 0..1 normalised activation
  eog: number | null; // -1..1 relative horizontal gaze
}

interface Props {
  visible: Record<Layer, boolean>;
  selected: OrganId | null;
  isolate: boolean;
  exploded: boolean;
  markers: boolean;
  fadeOthers: boolean;
  source: SourceInfo | null;
  segments: number;
  drive: React.RefObject<LiveDrive>;
  onSelect: (id: OrganId) => void;
}

/* ------------------------------------------------------------------ colours */
const C = {
  skin: "#e2b49a", bone: "#ece4cf", muscle: "#a8363f", heart: "#b3182f", artery: "#d42a3c", vein: "#2f56c4",
  lung: "#e88c95", airway: "#f2c9cc", brain: "#eba4b2", cerebellum: "#d98d9d", nerve: "#f2cf4a", sclera: "#f8fafc",
};

const LAYER_OF: Record<OrganId, Layer> = {
  heart: "circulatory", circulatory: "circulatory", lungs: "respiratory", respiratory: "respiratory", brain: "nervous", eyes: "nervous",
  nervous: "nervous", muscles: "muscular", skeletal: "skeletal", skin: "skin",
};

const EXPLODE: Record<Layer, V3> = {
  skin: [-1.25, 0, 0], muscular: [-0.75, 0, 0], skeletal: [-0.25, 0, 0], circulatory: [0.25, 0, 0], respiratory: [0.75, 0, 0], nervous: [1.25, 0, 0],
};

/* ------------------------------------------------------------------ geometry helpers */
const v = (p: V3) => new THREE.Vector3(...p);

function sampleRadius(radii: number[], t: number): number {
  if (radii.length === 1) return radii[0];
  const x = t * (radii.length - 1);
  const i = Math.min(radii.length - 2, Math.floor(x));
  const f = x - i;
  const s = f * f * (3 - 2 * f);
  return radii[i] * (1 - s) + radii[i + 1] * s;
}

/** A swept tube whose radius varies along its length (limbs, vessels, bones). */
function taper(points: V3[], radii: number[], lengthSegs: number, radial: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(v));
  const frames = curve.computeFrenetFrames(lengthSegs, false);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= lengthSegs; i++) {
    const t = i / lengthSegs;
    const p = curve.getPointAt(t);
    const r = sampleRadius(radii, t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const nx = Math.cos(a) * N.x + Math.sin(a) * B.x;
      const ny = Math.cos(a) * N.y + Math.sin(a) * B.y;
      const nz = Math.cos(a) * N.z + Math.sin(a) * B.z;
      pos.push(p.x + r * nx, p.y + r * ny, p.z + r * nz);
      nor.push(nx, ny, nz);
    }
  }
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Surface of revolution from [radius, height] pairs, optionally squashed front-to-back. */
function lathe(profile: [number, number][], segs: number, depth = 1): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  g.scale(1, 1, depth);
  g.computeVertexNormals();
  return g;
}

/** Folded (gyri-like) sphere for the brain. */
function folded(detail: number, amount: number, freq: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    n.fromBufferAttribute(p, i).normalize();
    const w = Math.sin(n.x * freq) * Math.sin(n.y * freq * 1.3 + 1.7) * Math.sin(n.z * freq * 0.9 + 0.4);
    n.multiplyScalar(1 + amount * w);
    p.setXYZ(i, n.x, n.y, n.z);
  }
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ materials */
type MatState = "normal" | "selected" | "glow" | "ghost";
const cache = new Map<string, THREE.MeshStandardMaterial>();

function material(color: string, state: MatState, opacity = 1, glow = "#22d3ee"): THREE.MeshStandardMaterial {
  const key = `${color}|${state}|${opacity}|${state === "glow" ? glow : ""}`;
  let m = cache.get(key);
  if (!m) {
    const ghost = state === "ghost";
    const alpha = ghost ? Math.min(opacity, 0.07) : state === "glow" && opacity < 1 ? 0.55 : opacity;
    const transparent = alpha < 1;
    m = new THREE.MeshStandardMaterial({
      color, roughness: 0.6, metalness: 0.02, transparent, opacity: alpha, depthWrite: !transparent,
      emissive: new THREE.Color(state === "glow" ? glow : state === "selected" ? "#22d3ee" : "#000000"),
      emissiveIntensity: state === "glow" ? 0.6 : state === "selected" ? 0.5 : 0,
    });
    m.userData = { base: color, state };
    cache.set(key, m);
  }
  return m;
}

/* ------------------------------------------------------------------ mesh wrapper */
interface Ctx {
  highlight: Set<string>;
  glow: string;
  selected: OrganId | null;
  fade: boolean;
  isolate: boolean;
  onSelect: (id: OrganId) => void;
}
const BodyCtx = createContext<Ctx | null>(null);

interface MProps {
  g: THREE.BufferGeometry;
  color: string;
  regions: [OrganId, ...string[]];
  opacity?: number;
  p?: V3;
  r?: V3;
  s?: V3;
}

function M({ g, color, regions, opacity = 1, p, r, s }: MProps) {
  const ctx = useContext(BodyCtx)!;
  const organ = regions[0];
  let state: MatState = "normal";
  if (regions.some((x) => ctx.highlight.has(x))) state = "glow";
  else if (ctx.selected === organ) state = "selected";
  else if ((ctx.fade && ctx.highlight.size > 0) || (ctx.isolate && ctx.selected && LAYER_OF[ctx.selected] === LAYER_OF[organ])) state = "ghost";
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    ctx.onSelect(organ);
  };
  return <mesh geometry={g} material={material(color, state, opacity, ctx.glow)} position={p} rotation={r} scale={s} onClick={click} />;
}

/* ------------------------------------------------------------------ body build */
const SIDES = [1, -1] as const;
const sideKey = (s: number) => (s > 0 ? "l" : "r");

function limbPoints(s: number) {
  const sh: V3 = [0.19 * s, 0.54, 0];
  const el: V3 = [0.25 * s, 0.275, -0.01];
  const wr: V3 = [0.292 * s, 0.03, 0.035];
  const hip: V3 = [0.09 * s, -0.1, 0];
  const kn: V3 = [0.1 * s, -0.52, 0.015];
  const an: V3 = [0.1 * s, -0.9, -0.01];
  const mid = (a: V3, b: V3, t = 0.5, dz = 0): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t + dz];
  return { sh, el, wr, hip, kn, an, mid };
}

function useGeometry(seg: number) {
  return useMemo(() => {
    const L = Math.max(10, seg);
    const R = Math.max(8, Math.round(seg * 0.6));
    const T = (pts: V3[], radii: number[], k = 1) => taper(pts, radii, Math.round(L * k), R);
    const sphere = new THREE.SphereGeometry(1, Math.max(12, seg), Math.max(10, Math.round(seg * 0.75)));
    const circle = new THREE.CircleGeometry(1, 24);

    const torso = lathe(
      [[0, -0.16], [0.085, -0.155], [0.135, -0.12], [0.155, -0.06], [0.153, 0.0], [0.14, 0.08], [0.128, 0.16], [0.135, 0.24],
        [0.152, 0.33], [0.165, 0.42], [0.17, 0.49], [0.158, 0.535], [0.11, 0.57], [0.055, 0.59], [0.046, 0.62], [0.048, 0.655], [0, 0.665]],
      Math.round(seg * 1.5), 0.62,
    );
    const head = lathe(
      [[0, 0.648], [0.035, 0.652], [0.058, 0.67], [0.075, 0.7], [0.085, 0.735], [0.088, 0.77], [0.086, 0.805], [0.078, 0.838], [0.06, 0.864], [0.032, 0.878], [0, 0.881]],
      Math.round(seg * 1.5), 1.12,
    );
    const heart = lathe([[0, -0.055], [0.018, -0.05], [0.035, -0.032], [0.046, -0.008], [0.048, 0.015], [0.042, 0.035], [0.025, 0.048], [0, 0.052]], seg, 0.8);
    const lung = lathe([[0, 0.13], [0.028, 0.125], [0.05, 0.09], [0.064, 0.03], [0.071, -0.04], [0.069, -0.09], [0.05, -0.122], [0, -0.112]], seg, 0.85);
    const brain = folded(seg > 30 ? 5 : seg > 20 ? 4 : 3, 0.06, 22);
    const cerebellum = folded(seg > 20 ? 4 : 3, 0.05, 40);

    const arms = SIDES.map((s) => {
      const { sh, el, wr, mid } = limbPoints(s);
      const hand: V3 = [0.305 * s, -0.075, 0.04];
      const fingers = [-1.5, -0.5, 0.5, 1.5].map((i) => {
        const x = (0.305 + i * 0.011) * s;
        const len = 0.042 - Math.abs(i) * 0.006;
        return T([[x, -0.1, 0.042], [x + 0.002 * s, -0.1 - len / 2, 0.046], [x + 0.003 * s, -0.1 - len, 0.048]], [0.0075, 0.0065, 0.0055], 0.4);
      });
      return {
        s, hand,
        skinUpper: T([sh, mid(sh, el, 0.5, 0.005), el], [0.048, 0.05, 0.04, 0.034]),
        skinFore: T([el, mid(el, wr, 0.5, 0.005), wr], [0.04, 0.037, 0.029, 0.023]),
        fingers,
        thumb: T([[0.32 * s, -0.06, 0.05], [0.326 * s, -0.085, 0.064], [0.325 * s, -0.105, 0.07]], [0.009, 0.0075, 0.0062], 0.4),
        muscleUpper: T([sh, mid(sh, el, 0.45, 0.012), el], [0.04, 0.045, 0.036, 0.028]),
        muscleFore: T([el, mid(el, wr, 0.4, 0.01), wr], [0.034, 0.033, 0.025, 0.019]),
        humerus: T([sh, el], [0.014, 0.011, 0.013], 0.6),
        forearmBone: T([el, wr], [0.011, 0.009, 0.011], 0.6),
        clavicle: T([[0.02 * s, 0.53, 0.07], [0.1 * s, 0.545, 0.05], [0.17 * s, 0.55, 0.0]], [0.008, 0.007, 0.009], 0.5),
        artery: T([[0.005 * s, 0.515, 0.0], [0.1 * s, 0.535, 0.005], sh, mid(sh, el, 0.5, 0.025), [el[0], el[1], el[2] + 0.025], mid(el, wr, 0.5, 0.028), [wr[0], wr[1], wr[2] + 0.012], [0.305 * s, -0.09, 0.045]], [0.0058, 0.005, 0.0042], 2),
        vein: T([[-0.02 * s, 0.5, -0.01], [0.1 * s, 0.525, -0.015], [sh[0], sh[1], -0.02], mid(sh, el, 0.5, -0.02), [el[0] + 0.012 * s, el[1], el[2] - 0.015], mid(el, wr, 0.5, -0.012), [wr[0], wr[1], wr[2] - 0.01]], [0.0058, 0.0048], 2),
        nerve: T([[0.03 * s, 0.56, -0.045], [0.15 * s, 0.535, -0.012], [sh[0], sh[1] - 0.02, 0.0], mid(sh, el, 0.5, 0.015), [el[0] - 0.008 * s, el[1], el[2] - 0.02], mid(el, wr, 0.5, 0.0), [wr[0], wr[1], wr[2] + 0.005], [0.305 * s, -0.1, 0.045]], [0.0035, 0.003], 2),
      };
    });

    const legs = SIDES.map((s) => {
      const { hip, kn, an, mid } = limbPoints(s);
      return {
        s,
        skinThigh: T([hip, mid(hip, kn, 0.5, 0.008), kn], [0.082, 0.075, 0.06, 0.047]),
        skinCalf: T([kn, mid(kn, an, 0.35, -0.01), an], [0.047, 0.055, 0.042, 0.029, 0.026]),
        muscleThigh: T([hip, mid(hip, kn, 0.5, 0.012), kn], [0.074, 0.068, 0.055, 0.04]),
        muscleCalf: T([kn, mid(kn, an, 0.35, -0.018), an], [0.04, 0.05, 0.038, 0.024, 0.02]),
        femur: T([[0.075 * s, -0.08, 0], hip, kn], [0.016, 0.017, 0.014, 0.017], 0.6),
        tibia: T([kn, an], [0.016, 0.012, 0.013], 0.6),
        artery: T([[0, -0.06, -0.035], [0.06 * s, -0.11, 0.01], mid(hip, kn, 0.4, 0.03), [kn[0] - 0.01 * s, kn[1], kn[2] - 0.02], mid(kn, an, 0.5, 0.0), [an[0], an[1], an[2] + 0.02], [0.1 * s, -0.95, 0.09]], [0.0068, 0.0052], 2),
        vein: T([[0, -0.03, -0.01], [0.075 * s, -0.11, 0.02], mid(hip, kn, 0.4, 0.04), [kn[0] + 0.012 * s, kn[1], kn[2] - 0.03], mid(kn, an, 0.5, -0.015), [an[0] + 0.012 * s, an[1], an[2]]], [0.0068, 0.0052], 2),
        nerve: T([[0.03 * s, -0.04, -0.06], [0.08 * s, -0.15, -0.035], mid(hip, kn, 0.5, -0.025), [kn[0], kn[1], kn[2] - 0.03], mid(kn, an, 0.5, -0.02), [an[0], an[1], an[2]]], [0.0045, 0.0035], 2),
      };
    });

    const ribs = SIDES.flatMap((s) =>
      Array.from({ length: 10 }, (_, k) => {
        const a = 0.138 - Math.abs(k - 3.5) * 0.007;
        const b = 0.085;
        const y0 = 0.505 - k * 0.031;
        const pts: V3[] = Array.from({ length: 9 }, (_, i) => {
          const phi = 0.25 + (i * (2.25 - 0.25)) / 8;
          return [s * a * Math.sin(phi), y0 - 0.055 * (phi / 2.25) ** 2, -b * Math.cos(phi) - 0.012];
        });
        pts.push([s * 0.02, y0 - 0.06 - k * 0.004, 0.072]); // costal cartilage to sternum
        return T(pts, [0.0055, 0.006, 0.005], 1.2);
      }),
    );

    return {
      sphere, circle, torso, head, heart, lung, brain, cerebellum, arms, legs, ribs,
      jaw: T([[-0.058, 0.715, -0.01], [-0.05, 0.68, 0.035], [0, 0.664, 0.072], [0.05, 0.68, 0.035], [0.058, 0.715, -0.01]], [0.011, 0.01, 0.009, 0.01, 0.011]),
      spineVertebrae: Array.from({ length: 24 }, (_, i) => {
        const t = i / 23;
        return { y: 0.64 - t * 0.7, z: -0.07 - 0.012 * Math.sin(t * Math.PI * 2), size: 0.022 + t * 0.012 };
      }),
      aorta: T([[0.022, 0.43, 0.04], [0.02, 0.49, 0.03], [0.008, 0.52, 0.005], [-0.01, 0.505, -0.035], [-0.014, 0.44, -0.05], [-0.012, 0.2, -0.05], [0, -0.06, -0.035]], [0.012, 0.011, 0.01, 0.009, 0.0085]),
      venaCava: T([[-0.025, 0.56, 0.0], [-0.022, 0.44, 0.02], [-0.02, 0.38, 0.025], [-0.022, 0.2, -0.02], [-0.02, -0.03, -0.01]], [0.009, 0.01, 0.009]),
      pulmonary: T([[0.038, 0.43, 0.06], [0.03, 0.47, 0.045], [0.0, 0.47, 0.02], [-0.06, 0.44, 0.0]], [0.009, 0.008, 0.007]),
      pulmonaryL: T([[0.03, 0.47, 0.045], [0.07, 0.45, 0.01]], [0.007, 0.006], 0.5),
      carotids: SIDES.map((s) => T([[0.01 * s, 0.515, 0.0], [0.025 * s, 0.6, 0.02], [0.035 * s, 0.68, 0.025], [0.045 * s, 0.72, 0.01]], [0.0055, 0.005, 0.0045])),
      trachea: T([[0, 0.64, 0.035], [0, 0.56, 0.03], [0, 0.475, 0.02]], [0.0115, 0.011]),
      bronchi: SIDES.map((s) => T([[0, 0.475, 0.02], [0.035 * s, 0.45, 0.012], [0.07 * s, 0.415, 0.0], [0.085 * s, 0.37, -0.005]], [0.0085, 0.007, 0.005])),
      brainstem: T([[0, 0.775, -0.02], [0, 0.72, -0.035], [0, 0.68, -0.045]], [0.013, 0.011]),
      cord: T([[0, 0.68, -0.045], [0, 0.5, -0.058], [0, 0.25, -0.066], [0, 0.02, -0.06], [0, -0.08, -0.055]], [0.007, 0.006, 0.005]),
    };
  }, [seg]);
}

/* ------------------------------------------------------------------ sensor markers */
function quatFor(normal: V3 | undefined): THREE.Quaternion {
  return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v(normal ?? [0, 0, 1]).normalize());
}

function Wire({ from, to, color }: { from: V3; to: V3; color: string }) {
  const g = useMemo(() => {
    const midpoint: V3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 - 0.06, (from[2] + to[2]) / 2 + 0.03];
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v(from), v(midpoint), v(to)]), 24, 0.0018, 5, false);
  }, [from, to]);
  return <mesh geometry={g}><meshStandardMaterial color={color} roughness={0.5} /></mesh>;
}

function Particles({ at, color }: { at: V3; color: string }) {
  const ref = useRef<THREE.Points>(null);
  const geom = useMemo(() => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pts = new Float32Array(240 * 3);
    for (let i = 0; i < 240; i++) {
      pts[i * 3] = (rnd() - 0.5) * 0.35;
      pts[i * 3 + 1] = (rnd() - 0.5) * 0.25;
      pts[i * 3 + 2] = (rnd() - 0.5) * 0.3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pts, 3));
    return g;
  }, []);
  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.rotation.y = clock.elapsedTime * 0.15;
      ref.current.position.y = Math.sin(clock.elapsedTime * 0.6) * 0.01;
    }
  });
  return (
    <group position={at}>
      <points ref={ref} geometry={geom}>
        <pointsMaterial color={color} size={0.006} sizeAttenuation transparent opacity={0.85} />
      </points>
    </group>
  );
}

function RadarWaves({ from, color }: { from: V3; color: string }) {
  const rings = useRef<THREE.Mesh[]>([]);
  useFrame(({ clock }) => {
    rings.current.forEach((m, i) => {
      if (!m) return;
      const t = (clock.elapsedTime * 0.5 + i / 3) % 1;
      m.position.z = from[2] - t * (from[2] - 0.12);
      m.scale.setScalar(0.6 + t * 1.2);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - t);
    });
  });
  return (
    <group>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(m) => { if (m) rings.current[i] = m; }} position={[from[0], from[1], from[2]]}>
          <torusGeometry args={[0.06, 0.0025, 6, 40]} />
          <meshBasicMaterial color={color} transparent opacity={0.6} />
        </mesh>
      ))}
    </group>
  );
}

function Marker({ p, color, device }: { p: Placement; color: string; device?: V3 }) {
  const wireColor = p.kind === "reference" ? "#9ca3af" : color;
  switch (p.kind) {
    case "electrode":
    case "reference":
      return (
        <group>
          <group position={p.position} quaternion={quatFor(p.normal)}>
            <mesh><cylinderGeometry args={[0.013, 0.013, 0.003, 24]} /><meshStandardMaterial color="#e5e7eb" metalness={0.5} roughness={0.3} /></mesh>
            <mesh position={[0, 0.002, 0]}><cylinderGeometry args={[0.0065, 0.0065, 0.004, 20]} /><meshStandardMaterial color={wireColor} emissive={wireColor} emissiveIntensity={0.6} /></mesh>
          </group>
          {device && <Wire from={p.position} to={device} color={wireColor} />}
        </group>
      );
    case "clip":
      return (
        <group>
          <group position={p.position}>
            <mesh><boxGeometry args={[0.028, 0.034, 0.03]} /><meshStandardMaterial color="#1f2937" roughness={0.4} /></mesh>
            <mesh position={[0, -0.004, 0.016]}><sphereGeometry args={[0.004, 12, 12]} /><meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={1.5} /></mesh>
          </group>
        </group>
      );
    case "cuff": {
      const axis = v(p.axis ?? [0, -1, 0]).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
      return (
        <group>
          <mesh position={p.position} quaternion={q}>
            <cylinderGeometry args={[0.056, 0.054, 0.1, 32, 1, true]} />
            <meshStandardMaterial color="#2563eb" roughness={0.8} side={THREE.DoubleSide} />
          </mesh>
          {device && <Wire from={[p.position[0] + 0.05, p.position[1], p.position[2] + 0.02]} to={device} color="#64748b" />}
        </group>
      );
    }
    case "radar":
      return (
        <group>
          <mesh position={p.position}><boxGeometry args={[0.085, 0.085, 0.014]} /><meshStandardMaterial color="#e5e7eb" roughness={0.5} /></mesh>
          <mesh position={[p.position[0], p.position[1], p.position[2] - 0.008]}><boxGeometry args={[0.05, 0.05, 0.002]} /><meshStandardMaterial color="#065f46" emissive={color} emissiveIntensity={0.4} /></mesh>
          <RadarWaves from={[p.position[0], p.position[1], p.position[2] - 0.02]} color={color} />
        </group>
      );
    case "ir":
      return (
        <group>
          <mesh position={p.position} quaternion={quatFor(p.normal)}><cylinderGeometry args={[0.013, 0.016, 0.06, 20]} /><meshStandardMaterial color="#374151" /></mesh>
          <mesh position={[p.position[0], p.position[1], (p.position[2] + 0.095) / 2]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.02, p.position[2] - 0.095, 20, 1, true]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.22} side={THREE.DoubleSide} />
          </mesh>
        </group>
      );
    case "mic":
      return (
        <group>
          <group position={p.position} quaternion={quatFor(p.normal)}>
            <mesh><cylinderGeometry args={[0.02, 0.022, 0.012, 28]} /><meshStandardMaterial color="#cbd5e1" metalness={0.6} roughness={0.25} /></mesh>
            <mesh position={[0, 0.007, 0]}><torusGeometry args={[0.02, 0.003, 8, 28]} /><meshStandardMaterial color="#111827" /></mesh>
          </group>
          {device && <Wire from={p.position} to={device} color="#475569" />}
        </group>
      );
    case "particles":
      return (
        <group>
          <Particles at={p.position} color={color} />
        </group>
      );
  }
}

function SourceMarkers({ source }: { source: SourceInfo }) {
  return (
    <group>
      {source.placements.map((p) => <Marker key={p.label} p={p} color={source.color} device={source.device?.position} />)}
      {source.device && (
        <group>
          <mesh position={source.device.position}><boxGeometry args={[0.07, 0.042, 0.02]} /><meshStandardMaterial color="#0f172a" roughness={0.4} /></mesh>
          <mesh position={[source.device.position[0] + 0.022, source.device.position[1] + 0.01, source.device.position[2] + 0.011]}>
            <sphereGeometry args={[0.004, 10, 10]} /><meshStandardMaterial color={source.color} emissive={source.color} emissiveIntensity={1.5} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/* ------------------------------------------------------------------ labels */
const ORGAN_LABELS: { id: OrganId; text: string; at: V3 }[] = [
  { id: "heart", text: "Heart", at: [0.11, 0.44, 0.13] },
  { id: "brain", text: "Brain", at: [0, 0.9, 0] },
  { id: "eyes", text: "Eyes", at: [0.12, 0.77, 0.1] },
  { id: "lungs", text: "Lungs", at: [-0.18, 0.45, 0.06] },
  { id: "respiratory", text: "Airways", at: [0.06, 0.61, 0.07] },
  { id: "muscles", text: "Muscles", at: [0.37, 0.32, 0.05] },
  { id: "skin", text: "Skin", at: [-0.25, -0.02, 0.1] },
  { id: "circulatory", text: "Blood vessels", at: [-0.36, 0.22, 0.06] },
  { id: "nervous", text: "Spinal cord and nerves", at: [-0.12, 0.12, -0.09] },
  { id: "skeletal", text: "Skeleton", at: [0.2, -0.62, 0.05] },
];


const LAYER_VISIBLE = (visible: Record<Layer, boolean>, isolate: boolean, selected: OrganId | null, source: SourceInfo | null, layer: Layer) =>
  visible[layer] && (!isolate || !selected || !!source || LAYER_OF[selected] === layer);

/** Screen labels for the current state (rendered by LabelOverlay, positioned by LabelProjector). */
export function bodyLabels(o: {
  visible: Record<Layer, boolean>; selected: OrganId | null; isolate: boolean; exploded: boolean; labels: boolean; markers: boolean;
  source: SourceInfo | null; onSelect: (id: OrganId) => void; onPickSource: (id: string) => void;
}): BodyLabel[] {
  if (o.exploded) return [];
  const out: BodyLabel[] = [];
  if (o.source) {
    if (!o.markers) return out;
    const src = o.source;
    src.placements.forEach((p, i) => {
      const n = v(p.normal ?? [0, 0, 1]).normalize();
      const stagger = i % 2 === 1 && Math.abs(p.position[0] - src.placements[i - 1].position[0]) < 0.05 ? -0.045 : 0;
      const side = Math.sign(p.position[0]) || 1;
      let at: V3 = [p.position[0] + n.x * 0.04 + side * 0.09, p.position[1] + n.y * 0.04 + (p.kind === "reference" ? -0.03 : 0.025) + stagger, p.position[2] + n.z * 0.04];
      if (p.kind === "radar" || p.kind === "ir") at = [p.position[0], p.position[1] + 0.08, p.position[2]];
      if (p.kind === "particles") at = [p.position[0], p.position[1] + 0.16, p.position[2]];
      if (p.kind === "cuff") at = [p.position[0] + 0.12, p.position[1] + 0.06, p.position[2] + 0.05];
      if (p.kind === "clip") at = [p.position[0] + 0.07, p.position[1] - 0.03, p.position[2] + 0.04];
      out.push({ key: `p-${p.label}`, text: p.label, at, color: p.kind === "reference" ? "#9ca3af" : src.color, variant: "marker" });
    });
    if (src.device) {
      const d = src.device.position;
      out.push({ key: "device", text: src.device.label, at: [d[0], d[1] + 0.045, d[2]], color: src.color, variant: "marker" });
    }
    return out;
  }
  if (o.labels) {
    for (const l of ORGAN_LABELS) {
      if (LAYER_VISIBLE(o.visible, o.isolate, o.selected, null, LAYER_OF[l.id]) && (!o.isolate || !o.selected || o.selected === l.id)) {
        out.push({ key: `o-${l.id}`, text: l.text, at: l.at, color: "rgb(34 211 238 / 0.5)", variant: "organ", onClick: () => o.onSelect(l.id) });
      }
    }
  }
  if (o.markers) {
    for (const s of SOURCES) out.push({ key: `d-${s.id}`, text: s.id, at: s.dot ?? s.placements[0].position, color: s.color, variant: "dot", onClick: () => o.onPickSource(s.id) });
  }
  return out;
}

/* ------------------------------------------------------------------ main component */
export function ProceduralBody({ visible, selected, isolate, exploded, markers, fadeOthers, source, segments, drive, onSelect }: Props) {
  const G = useGeometry(segments);
  const layerRefs = useRef<Partial<Record<Layer, THREE.Group>>>({});
  const heart = useRef<THREE.Group>(null);
  const lungs = useRef<THREE.Group>(null);
  const eyes = useRef<THREE.Group>(null);
  const phase = useRef({ heart: 0, breath: 0 });
  const target = useMemo(() => new THREE.Vector3(), []);
  const emgColor = useMemo(() => new THREE.Color(), []);

  const ctx = useMemo<Ctx>(
    () => ({ highlight: new Set(source?.regions ?? []), glow: source?.color ?? "#22d3ee", selected, fade: fadeOthers, isolate, onSelect }),
    [source, selected, fadeOthers, isolate, onSelect],
  );
  const shown = (layer: Layer) => visible[layer] && (!isolate || !selected || source || LAYER_OF[selected] === layer);

  useFrame(({ clock }, dt) => {
    const d = drive.current;
    const ease = Math.min(1, dt * 4);
    for (const [layer, g] of Object.entries(layerRefs.current) as [Layer, THREE.Group][]) {
      g.position.lerp(target.set(...(exploded ? EXPLODE[layer] : ([0, 0, 0] as V3))), ease);
    }
    const pulse = 0.45 + 0.35 * Math.sin(clock.elapsedTime * 4);
    const emg = d?.emg ?? 0;
    for (const m of cache.values()) {
      if (m.userData.state === "glow") m.emissiveIntensity = pulse;
      if (m.userData.base === C.muscle) m.color.set(C.muscle).lerp(emgColor.set("#ffb020"), emg);
    }
    if (heart.current) {
      if (d?.heartRate) {
        phase.current.heart = (phase.current.heart + (dt * d.heartRate) / 60) % 1;
        const p = phase.current.heart;
        heart.current.scale.setScalar(1 + Math.exp(-((p - 0.1) ** 2) / 0.004) * 0.11 + Math.exp(-((p - 0.35) ** 2) / 0.006) * 0.04);
      } else heart.current.scale.setScalar(1);
    }
    if (lungs.current) {
      if (d?.breathRate) {
        phase.current.breath = (phase.current.breath + (dt * d.breathRate) / 60) % 1;
        const s = 1 + 0.07 * (0.5 - 0.5 * Math.cos(2 * Math.PI * phase.current.breath));
        lungs.current.scale.set(s, 1 + (s - 1) * 0.6, s);
      } else lungs.current.scale.setScalar(1);
    }
    if (eyes.current) eyes.current.rotation.y = THREE.MathUtils.lerp(eyes.current.rotation.y, (d?.eog ?? 0) * 0.35, ease);
  });

  const setRef = (layer: Layer) => (g: THREE.Group | null) => {
    if (g) layerRefs.current[layer] = g;
  };
  const sph = G.sphere;

  return (
    <BodyCtx.Provider value={ctx}>
      <group>
        {shown("skin") && (
          <group ref={setRef("skin")}>
            <M g={G.torso} color={C.skin} regions={["skin"]} opacity={0.2} />
            <M g={G.head} color={C.skin} regions={["skin", "head"]} opacity={0.2} p={[0, 0, 0.005]} />
            <M g={sph} color={C.skin} regions={["skin", "head"]} opacity={0.2} p={[0, 0.748, 0.1]} s={[0.012, 0.022, 0.016]} />
            {SIDES.map((s) => <M key={`ear${s}`} g={sph} color={C.skin} regions={["skin", "head"]} opacity={0.2} p={[0.088 * s, 0.75, 0.0]} s={[0.01, 0.026, 0.017]} />)}
            {G.arms.map((a) => (
              <group key={a.s}>
                <M g={a.skinUpper} color={C.skin} regions={["skin", `upperarm_${sideKey(a.s)}`]} opacity={0.2} />
                <M g={a.skinFore} color={C.skin} regions={["skin", `forearm_${sideKey(a.s)}`]} opacity={0.2} />
                <M g={sph} color={C.skin} regions={["skin", `hand_${sideKey(a.s)}`]} opacity={0.2} p={a.hand} s={[0.03, 0.033, 0.013]} />
                {[...a.fingers, a.thumb].map((f, i) => <M key={i} g={f} color={C.skin} regions={["skin", `hand_${sideKey(a.s)}`]} opacity={0.2} />)}
              </group>
            ))}
            {G.legs.map((l) => (
              <group key={l.s}>
                <M g={l.skinThigh} color={C.skin} regions={["skin"]} opacity={0.2} />
                <M g={l.skinCalf} color={C.skin} regions={["skin"]} opacity={0.2} />
                <M g={sph} color={C.skin} regions={["skin"]} opacity={0.2} p={[0.1 * l.s, -0.95, 0.04]} s={[0.036, 0.028, 0.085]} />
              </group>
            ))}
          </group>
        )}
        {shown("skeletal") && (
          <group ref={setRef("skeletal")}>
            <M g={sph} color={C.bone} regions={["skeletal"]} p={[0, 0.778, -0.005]} s={[0.079, 0.094, 0.092]} />
            <M g={G.jaw} color={C.bone} regions={["skeletal"]} />
            {G.spineVertebrae.map((b, i) => <M key={i} g={sph} color={C.bone} regions={["skeletal"]} p={[0, b.y, b.z]} s={[b.size * 0.75, 0.011, b.size * 0.6]} />)}
            {G.ribs.map((g, i) => <M key={i} g={g} color={C.bone} regions={["skeletal"]} />)}
            <M g={sph} color={C.bone} regions={["skeletal"]} p={[0, 0.42, 0.074]} s={[0.014, 0.085, 0.006]} />
            {SIDES.map((s) => <M key={`sc${s}`} g={sph} color={C.bone} regions={["skeletal"]} p={[0.1 * s, 0.45, -0.085]} s={[0.05, 0.065, 0.008]} r={[0, 0.3 * s, 0]} />)}
            {SIDES.map((s) => <M key={`il${s}`} g={sph} color={C.bone} regions={["skeletal"]} p={[0.075 * s, -0.045, -0.015]} s={[0.065, 0.055, 0.03]} r={[0, 0.5 * s, -0.25 * s]} />)}
            <M g={sph} color={C.bone} regions={["skeletal"]} p={[0, -0.11, 0.035]} s={[0.04, 0.016, 0.012]} />
            {G.arms.map((a) => (
              <group key={a.s}>
                <M g={a.humerus} color={C.bone} regions={["skeletal"]} />
                <M g={a.forearmBone} color={C.bone} regions={["skeletal"]} />
                <M g={a.clavicle} color={C.bone} regions={["skeletal"]} />
                {[[0.19, 0.54, 0, 0.022], [0.25, 0.275, -0.01, 0.016], [0.292, 0.03, 0.035, 0.013]].map(([x, y, z, r]) => <M key={y} g={sph} color={C.bone} regions={["skeletal"]} p={[x * a.s, y, z]} s={[r, r, r]} />)}
              </group>
            ))}
            {G.legs.map((l) => (
              <group key={l.s}>
                <M g={l.femur} color={C.bone} regions={["skeletal"]} />
                <M g={l.tibia} color={C.bone} regions={["skeletal"]} />
                {[[0.09, -0.1, 0, 0.022], [0.1, -0.52, 0.015, 0.021], [0.1, -0.9, -0.01, 0.016]].map(([x, y, z, r]) => <M key={y} g={sph} color={C.bone} regions={["skeletal"]} p={[x * l.s, y, z]} s={[r, r, r]} />)}
                <M g={sph} color={C.bone} regions={["skeletal"]} p={[0.1 * l.s, -0.55, 0.042]} s={[0.015, 0.018, 0.008]} />
              </group>
            ))}
          </group>
        )}
        {shown("muscular") && (
          <group ref={setRef("muscular")}>
            {SIDES.map((s) => (
              <group key={s}>
                <M g={sph} color={C.muscle} regions={["muscles"]} p={[0.195 * s, 0.515, 0.0]} s={[0.046, 0.062, 0.052]} />
                <M g={sph} color={C.muscle} regions={["muscles"]} p={[0.072 * s, 0.452, 0.07]} s={[0.075, 0.058, 0.028]} r={[0, 0, -0.15 * s]} />
                <M g={sph} color={C.muscle} regions={["muscles"]} p={[0.065 * s, -0.075, -0.07]} s={[0.07, 0.066, 0.045]} />
                <M g={sph} color={C.muscle} regions={["muscles"]} p={[0.1 * s, 0.42, -0.075]} s={[0.07, 0.11, 0.022]} />
                {[0, 1, 2].map((i) => <M key={i} g={sph} color={C.muscle} regions={["muscles"]} p={[0.031 * s, 0.32 - i * 0.065, 0.077 - i * 0.003]} s={[0.028, 0.03, 0.012]} />)}
              </group>
            ))}
            {G.arms.map((a) => (
              <group key={a.s}>
                <M g={a.muscleUpper} color={C.muscle} regions={["muscles", `upperarm_${sideKey(a.s)}`]} />
                <M g={a.muscleFore} color={C.muscle} regions={["muscles", `forearm_${sideKey(a.s)}`]} />
              </group>
            ))}
            {G.legs.map((l) => (
              <group key={l.s}>
                <M g={l.muscleThigh} color={C.muscle} regions={["muscles"]} />
                <M g={l.muscleCalf} color={C.muscle} regions={["muscles"]} />
              </group>
            ))}
          </group>
        )}
        {shown("circulatory") && (
          <group ref={setRef("circulatory")}>
            <group ref={heart} position={[0.03, 0.395, 0.035]} rotation={[0.25, 0.15, -0.55]}>
              <M g={G.heart} color={C.heart} regions={["heart"]} />
              <M g={sph} color="#9f1239" regions={["heart"]} p={[-0.024, 0.042, -0.012]} s={[0.022, 0.02, 0.02]} />
              <M g={sph} color="#9f1239" regions={["heart"]} p={[0.022, 0.044, -0.016]} s={[0.02, 0.018, 0.018]} />
            </group>
            <M g={G.aorta} color={C.artery} regions={["heart"]} />
            <M g={G.pulmonary} color="#6d5bd0" regions={["heart"]} />
            <M g={G.pulmonaryL} color="#6d5bd0" regions={["heart"]} />
            <M g={G.venaCava} color={C.vein} regions={["circulatory"]} />
            {G.carotids.map((g, i) => <M key={i} g={g} color={C.artery} regions={["circulatory"]} />)}
            {G.arms.map((a) => (
              <group key={a.s}>
                <M g={a.artery} color={C.artery} regions={["circulatory", `arm_artery_${sideKey(a.s)}`]} />
                <M g={a.vein} color={C.vein} regions={["circulatory"]} />
              </group>
            ))}
            {G.legs.map((l) => (
              <group key={l.s}>
                <M g={l.artery} color={C.artery} regions={["circulatory"]} />
                <M g={l.vein} color={C.vein} regions={["circulatory"]} />
              </group>
            ))}
          </group>
        )}
        {shown("respiratory") && (
          <group ref={setRef("respiratory")}>
            <group ref={lungs} position={[0, 0.405, -0.005]}>
              <M g={G.lung} color={C.lung} regions={["lungs"]} opacity={0.95} p={[-0.08, 0, 0]} s={[0.95, 1, 1]} />
              <M g={G.lung} color={C.lung} regions={["lungs"]} opacity={0.95} p={[0.085, -0.005, -0.005]} s={[0.82, 0.95, 1]} />
            </group>
            <M g={G.trachea} color={C.airway} regions={["respiratory", "airways"]} />
            {G.bronchi.map((g, i) => <M key={i} g={g} color={C.airway} regions={["respiratory", "airways"]} />)}
            <M g={sph} color={C.airway} regions={["respiratory", "airways"]} p={[0, 0.628, 0.04]} s={[0.018, 0.02, 0.014]} />
          </group>
        )}
        {shown("nervous") && (
          <group ref={setRef("nervous")}>
            {SIDES.map((s) => <M key={s} g={G.brain} color={C.brain} regions={["brain"]} p={[0.035 * s, 0.792, -0.004]} s={[0.035, 0.05, 0.076]} />)}
            <M g={G.cerebellum} color={C.cerebellum} regions={["brain"]} p={[0, 0.74, -0.058]} s={[0.046, 0.027, 0.03]} />
            <M g={G.brainstem} color={C.cerebellum} regions={["brain"]} />
            <group ref={eyes}>
              {SIDES.map((s) => (
                <group key={s} position={[0.033 * s, 0.757, 0.077]}>
                  <M g={sph} color={C.sclera} regions={["eyes"]} s={[0.0165, 0.0165, 0.0165]} />
                  <M g={G.circle} color="#3b6e8f" regions={["eyes"]} p={[0, 0, 0.0163]} s={[0.0075, 0.0075, 1]} />
                  <M g={G.circle} color="#050505" regions={["eyes"]} p={[0, 0, 0.0166]} s={[0.0034, 0.0034, 1]} />
                </group>
              ))}
            </group>
            <M g={G.cord} color={C.nerve} regions={["nervous"]} />
            {G.arms.map((a) => <M key={`n${a.s}`} g={a.nerve} color={C.nerve} regions={["nervous"]} />)}
            {G.legs.map((l) => <M key={`n${l.s}`} g={l.nerve} color={C.nerve} regions={["nervous"]} />)}
          </group>
        )}
        {markers && !exploded && source && <SourceMarkers source={source} />}
      </group>
    </BodyCtx.Provider>
  );
}
