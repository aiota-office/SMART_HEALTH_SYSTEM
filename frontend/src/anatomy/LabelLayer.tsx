/*
 * 3D-anchored HTML labels without nested React roots: the overlay is ordinary React DOM, and a
 * component inside the Canvas moves each label to its projected screen position every frame.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import type { V3 } from "./sources";

export interface BodyLabel {
  key: string;
  text: string;
  at: V3;
  color: string;
  variant: "organ" | "marker" | "dot";
  onClick?: () => void;
}

export type LabelNodes = React.RefObject<Map<string, HTMLElement>>;

export function LabelProjector({ labels, nodes }: { labels: BodyLabel[]; nodes: LabelNodes }) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    for (const l of labels) {
      const el = nodes.current.get(l.key);
      if (!el) continue;
      v.set(...l.at).project(camera);
      const hidden = v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2;
      el.style.visibility = hidden ? "hidden" : "visible";
      if (!hidden) el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -50%)`;
    }
  });
  return null;
}

export function LabelOverlay({ labels, nodes }: { labels: BodyLabel[]; nodes: LabelNodes }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-label="Body labels">
      {labels.map((l) => (
        <button
          key={l.key}
          ref={(el) => {
            if (el) nodes.current.set(l.key, el);
            else nodes.current.delete(l.key);
          }}
          onClick={l.onClick}
          tabIndex={l.onClick ? 0 : -1}
          style={{ borderColor: l.color, visibility: "hidden" }}
          className={
            l.variant === "dot"
              ? "pointer-events-auto absolute top-0 left-0 flex items-center gap-1 rounded-full border bg-[#0b1428]/85 py-0.5 pr-1.5 pl-0.5 text-[10px] font-semibold whitespace-nowrap text-slate-100"
              : `${l.onClick ? "pointer-events-auto" : ""} absolute top-0 left-0 rounded-md border bg-[#0b1428]/88 px-1.5 py-0.5 text-[10px] whitespace-nowrap text-slate-100`
          }
        >
          {l.variant === "dot" && <span className="size-2.5 rounded-full" style={{ background: l.color }} />}
          {l.text}
        </button>
      ))}
    </div>
  );
}
