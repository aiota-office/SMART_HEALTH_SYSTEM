import { describe, expect, it } from "vitest";
import { measure, toCsv } from "./measure";
import { Ring } from "./ring";
import { applyFilter, decimate, FilterError, findTrigger } from "./signal";

const sine = (f: number, fs: number, seconds: number, amp = 1, offset = 0) =>
  Float32Array.from({ length: fs * seconds }, (_, i) => offset + amp * Math.sin((2 * Math.PI * f * i) / fs));

describe("Ring", () => {
  it("keeps only the newest samples in order", () => {
    const r = new Ring(4, "mV", 4);
    r.push([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(Array.from(r.latest(3))).toEqual([18, 19, 20]);
    expect(r.size).toBe(16);
    expect(r.latest(100).length).toBe(16);
  });
});

describe("measure", () => {
  it("reports frequency, amplitude, offset and RMS of a known sine", () => {
    const m = measure(sine(5, 250, 4, 2, 1), 250)!;
    expect(m.frequency).toBeCloseTo(5, 1);
    expect(m.peakToPeak).toBeCloseTo(4, 1); // sampling misses the exact crest by <0.3 %
    expect(m.offset).toBeCloseTo(1, 2);
    expect(m.acRms).toBeCloseTo(Math.SQRT2, 2);
  });
  it("returns no frequency for a flat signal", () => {
    expect(measure(new Float32Array(100), 100)!.frequency).toBeNull();
  });
});

describe("filters", () => {
  it("low-pass attenuates a high tone", () => {
    const y = applyFilter(sine(60, 250, 4), 250, { kind: "lowpass", high: 10 });
    const tail = y.slice(500);
    expect(Math.max(...tail.map(Math.abs))).toBeLessThan(0.05);
  });
  it("notch removes mains but keeps a slow tone", () => {
    const x = sine(50, 500, 4).map((v, i) => v + Math.sin((2 * Math.PI * 5 * i) / 500));
    const m = measure(applyFilter(x, 500, { kind: "notch50" }).slice(1000), 500)!;
    expect(m.frequency).toBeCloseTo(5, 0);
    expect(m.peakToPeak).toBeLessThan(2.3);
  });
  it("rejects cutoffs above Nyquist", () => {
    expect(() => applyFilter(sine(5, 100, 1), 100, { kind: "lowpass", high: 80 })).toThrow(FilterError);
  });
});

describe("display helpers", () => {
  it("decimation keeps extremes", () => {
    const y = new Float32Array(10000);
    y[1234] = 9;
    y[8000] = -7;
    const d = decimate(y, 500);
    expect(d.value.length).toBeLessThanOrEqual(500);
    expect(Math.max(...d.value)).toBe(9);
    expect(Math.min(...d.value)).toBe(-7);
  });
  it("finds the latest rising trigger", () => {
    const y = sine(2, 100, 3);
    const i = findTrigger(y, 0, 50)!;
    expect(y[i - 1]).toBeLessThan(0);
    expect(y[i]).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThanOrEqual(250);
  });
  it("CSV escapes formulas and quotes", () => {
    expect(toCsv([["=cmd()", 'a"b', 1]])).toBe(`'=cmd(),"a""b",1`);
  });
});
