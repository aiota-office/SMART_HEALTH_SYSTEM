import { describe, expect, it } from "vitest";
import { SPOTS } from "../components/BodyTwin";
import { ORGANS } from "./organs";
import { ORGAN_SPOTS, POINTS } from "./TwinBody3D";

describe("3D twin sensor points", () => {
  it("places every kit sensor on the body and links it to a real body part", () => {
    for (const s of SPOTS) {
      expect(POINTS[s.id], s.id).toBeDefined();
      expect(ORGANS.some((o) => o.id === POINTS[s.id].organ), s.id).toBe(true);
    }
  });

  it("lists, for every body part, only sensors that exist", () => {
    const ids = new Set(SPOTS.map((s) => s.id));
    for (const o of ORGANS) for (const id of ORGAN_SPOTS[o.id]) expect(ids.has(id), `${o.id} -> ${id}`).toBe(true);
  });

  it("keeps points inside the body's reach (metres, standing adult)", () => {
    for (const [id, p] of Object.entries(POINTS)) {
      expect(Math.abs(p.at[0]), id).toBeLessThan(0.6);
      expect(p.at[1], id).toBeGreaterThan(-1);
      expect(p.at[1], id).toBeLessThan(1);
    }
  });
});
