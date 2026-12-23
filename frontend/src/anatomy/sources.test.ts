import { describe, expect, it } from "vitest";
import { ORGANS } from "./organs";
import { SOURCES } from "./sources";

const SIM_CHANNELS = ["ECG", "EEG", "EMG", "EOG", "PCG", "PPG", "RESP", "GSR", "TEMP", "NIBP", "BIOZ", "DUST"];
const EXPERIMENTS = ["ecg", "eeg", "emg", "hhi", "eog", "pcg", "resp", "nibp", "bt", "spo2", "hr", "bioz", "gsr", "dust"];

describe("anatomy sources", () => {
  it("covers every source listed in the lab, once", () => {
    expect(SOURCES.map((s) => s.id)).toEqual(["ECG", "EEG", "EMG", "EOG", "PPG", "RESP", "PCG", "GSR", "NIBP", "BIOZ", "TEMP", "DUST"]);
  });

  it.each(SOURCES)("$id is consistent", (s) => {
    expect(SIM_CHANNELS).toContain(s.channel);
    expect(EXPERIMENTS).toContain(s.experiment);
    expect(s.regions.length).toBeGreaterThan(0);
    expect(s.placements.length).toBeGreaterThan(0);
    for (const o of s.organs) expect(ORGANS.map((x) => x.id)).toContain(o);
    for (const p of s.placements) expect(p.position.every(Number.isFinite)).toBe(true);
    expect(new Set(s.placements.map((p) => p.label)).size).toBe(s.placements.length);
  });

  it("marks sources without procured hardware as simulation only", () => {
    const sim = SOURCES.filter((s) => s.status === "simulation").map((s) => s.id).sort();
    expect(sim).toEqual(["BIOZ", "DUST", "NIBP", "PCG"]);
  });
});
