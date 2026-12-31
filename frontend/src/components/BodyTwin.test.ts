import { describe, expect, it } from "vitest";
import type { HardwareStatus, Scalar } from "../stores/live";
import { SPOTS, spotState } from "./BodyTwin";

const NOW = 1_000_000;
const spot = (id: string) => SPOTS.find((s) => s.id === id)!;
const scalar = (p: Partial<Scalar>): Scalar => ({ value: 36, unit: "degC", quality: "valid", mode: "hardware", at: NOW - 1000, ...p });
const hw = (p: Partial<HardwareStatus>) => ({ state: "connected", stale: false, sensor: "GROVE_EMG", mode: "hardware", port: "COM3", device_uid: "SH-EMG-001", ...p }) as HardwareStatus;

describe("body twin states", () => {
  it("shows a fresh hardware reading as hardware with its value", () => {
    const s = spotState(spot("temp"), { temperature: scalar({}) }, null, "hardware", NOW, NOW);
    expect(s.tone).toBe("hw");
    expect(s.value).toBe("36.0 °C");
  });

  it("labels simulator values as simulated, never as hardware", () => {
    const s = spotState(spot("heart"), { heart_rate: scalar({ value: 80, unit: "bpm", mode: "simulation" }) }, null, "simulation", NOW, NOW);
    expect(s.tone).toBe("sim");
  });

  it("never shows a stale, invalid or missing value", () => {
    const stale = spotState(spot("temp"), { temperature: scalar({ at: NOW - 60_000 }) }, null, "hardware", null, NOW);
    const invalid = spotState(spot("temp"), { temperature: scalar({ quality: "invalid" }) }, null, "hardware", null, NOW);
    const missing = spotState(spot("spo2"), {}, null, "hardware", null, NOW);
    for (const s of [stale, invalid, missing]) {
      expect(s.tone).toBe("off");
      expect(s.value).toBe("Not connected");
    }
  });

  it("marks a waveform board as streaming only while that board is connected and fresh", () => {
    expect(spotState(spot("muscle"), {}, hw({}), "hardware", NOW, NOW).value).toBe("Streaming");
    expect(spotState(spot("muscle"), {}, hw({ stale: true }), "hardware", NOW, NOW).tone).toBe("off");
    expect(spotState(spot("muscle"), {}, hw({ sensor: "GROVE_GSR" }), "hardware", NOW, NOW).tone).toBe("off");
  });
});
