import { useGLTF } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { OrganId } from "./organs";

const PREFIXES: OrganId[] = ["heart", "brain", "eyes", "lungs", "muscles", "skin", "circulatory", "respiratory", "nervous", "skeletal"];

export const MODEL_URL = "/models/anatomy.glb";

function organOf(object: THREE.Object3D | null): OrganId | null {
  for (let o = object; o; o = o.parent) {
    const name = o.name.toLowerCase();
    const hit = PREFIXES.find((p) => name.startsWith(p));
    if (hit) return hit;
  }
  return null;
}

/** Loads a licensed GLB whose node names start with an organ id (see public/models/README.md). */
export function GlbBody({ selected, highlight, glow, onSelect }: { selected: OrganId | null; highlight: OrganId[]; glow: string; onSelect: (id: OrganId) => void }) {
  // Draco is disabled so no decoder is fetched from a CDN; Meshopt decoding is bundled.
  const gltf = useGLTF(MODEL_URL, false, true);
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);

  useEffect(() => {
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const organ = organOf(o);
      // Always start from the model's own materials so highlights never accumulate.
      o.userData.original ??= o.material;
      const original = o.userData.original as THREE.Material | THREE.Material[];
      const mats = (Array.isArray(original) ? original : [original]) as THREE.MeshStandardMaterial[];
      o.material = mats.map((m) => {
        const copy = m.clone();
        const lit = !!organ && highlight.includes(organ);
        if ("emissive" in copy) {
          copy.emissive = new THREE.Color(lit ? glow : organ && organ === selected ? "#22d3ee" : "#000000");
          copy.emissiveIntensity = lit ? 0.7 : organ === selected ? 0.5 : 0;
        }
        if (highlight.length && !lit) {
          copy.transparent = true;
          copy.opacity = 0.15;
          copy.depthWrite = false;
        }
        return copy;
      });
      if (mats.length === 1) o.material = (o.material as THREE.Material[])[0];
    });
  }, [scene, selected, highlight, glow]);

  return (
    <primitive
      object={scene}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        const organ = organOf(e.object);
        if (organ) onSelect(organ);
      }}
    />
  );
}

export async function hasImportedModel(): Promise<boolean> {
  try {
    const res = await fetch(MODEL_URL, { method: "HEAD" });
    const type = res.headers.get("content-type") ?? "";
    return res.ok && !type.includes("text/html"); // the SPA fallback returns HTML for missing files
  } catch {
    return false;
  }
}
