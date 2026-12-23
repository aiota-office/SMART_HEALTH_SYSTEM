/** Light-weight display-side processing. Analysis of record is done on the server (SciPy). */

export type FilterKind = "none" | "lowpass" | "highpass" | "bandpass" | "notch50" | "notch60" | "moving_average";

export interface DisplayFilter {
  kind: FilterKind;
  low?: number;
  high?: number;
}

class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(
    private b0: number,
    private b1: number,
    private b2: number,
    private a1: number,
    private a2: number,
  ) {}
  step(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** RBJ cookbook biquads (Q = 0.7071 gives a 2nd-order Butterworth response). */
function biquad(kind: "lowpass" | "highpass" | "notch", f0: number, fs: number, q = Math.SQRT1_2): Biquad {
  const w = (2 * Math.PI * f0) / fs;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  let b: [number, number, number];
  if (kind === "lowpass") b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (kind === "highpass") b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else b = [1, -2 * cos, 1];
  return new Biquad(b[0] / a0, b[1] / a0, b[2] / a0, (-2 * cos) / a0, (1 - alpha) / a0);
}

export class FilterError extends Error {}

export function validateCutoff(f: number | undefined, fs: number): number {
  if (f === undefined || !Number.isFinite(f) || f <= 0 || f >= fs / 2) {
    throw new FilterError(`Cutoff must be between 0 and ${fs / 2} Hz (Nyquist) at ${fs} samples/s`);
  }
  return f;
}

export function applyFilter(x: Float32Array, fs: number, filter: DisplayFilter): Float32Array {
  if (filter.kind === "none") return x;
  if (filter.kind === "moving_average") {
    const w = Math.max(1, Math.round(fs * 0.02));
    const out = new Float32Array(x.length);
    let sum = 0;
    for (let i = 0; i < x.length; i++) {
      sum += x[i] - (i >= w ? x[i - w] : 0);
      out[i] = sum / Math.min(i + 1, w);
    }
    return out;
  }
  const stages: Biquad[] = [];
  if (filter.kind === "lowpass") stages.push(biquad("lowpass", validateCutoff(filter.high, fs), fs));
  if (filter.kind === "highpass") stages.push(biquad("highpass", validateCutoff(filter.low, fs), fs));
  if (filter.kind === "bandpass") {
    const lo = validateCutoff(filter.low, fs);
    const hi = validateCutoff(filter.high, fs);
    if (lo >= hi) throw new FilterError("Low cutoff must be below high cutoff");
    stages.push(biquad("highpass", lo, fs), biquad("lowpass", hi, fs));
  }
  if (filter.kind === "notch50" || filter.kind === "notch60") {
    stages.push(biquad("notch", validateCutoff(filter.kind === "notch50" ? 50 : 60, fs), fs, 8));
  }
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let v = x[i];
    for (const s of stages) v = s.step(v);
    out[i] = v;
  }
  return out;
}

/** Min/max decimation keeps peaks visible when there are more samples than pixels. */
export function decimate(y: Float32Array, maxPoints: number): { index: number[]; value: number[] } {
  const index: number[] = [];
  const value: number[] = [];
  if (y.length <= maxPoints) {
    for (let i = 0; i < y.length; i++) {
      index.push(i);
      value.push(y[i]);
    }
    return { index, value };
  }
  const bucket = Math.ceil(y.length / Math.floor(maxPoints / 2));
  for (let start = 0; start < y.length; start += bucket) {
    let lo = start;
    let hi = start;
    const end = Math.min(y.length, start + bucket);
    for (let i = start; i < end; i++) {
      if (y[i] < y[lo]) lo = i;
      if (y[i] > y[hi]) hi = i;
    }
    for (const i of lo < hi ? [lo, hi] : [hi, lo]) {
      index.push(i);
      value.push(y[i]);
    }
  }
  return { index, value };
}

/** Index of the latest rising crossing of `level` leaving at least `after` samples to its right. */
export function findTrigger(y: Float32Array, level: number, after: number): number | null {
  for (let i = y.length - 1 - after; i > 0; i--) {
    if (y[i - 1] < level && y[i] >= level) return i;
  }
  return null;
}
