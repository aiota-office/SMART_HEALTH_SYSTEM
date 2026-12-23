export interface Measurements {
  min: number;
  max: number;
  peakToPeak: number;
  offset: number;
  rms: number;
  acRms: number;
  frequency: number | null;
  period: number | null;
}

/** Oscilloscope-style measurements over a window of samples. */
export function measure(y: ArrayLike<number>, fs: number): Measurements | null {
  const n = y.length;
  if (n < 4 || !(fs > 0)) return null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = y[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sumSq += v * v;
  }
  const mean = sum / n;
  const rms = Math.sqrt(sumSq / n);
  const acRms = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  // Rising crossings of the mean with 10 % hysteresis reject noise-induced double counts.
  const hyst = (max - min) * 0.1;
  const crossings: number[] = [];
  let armed = false;
  for (let i = 1; i < n; i++) {
    if (y[i] < mean - hyst) armed = true;
    if (armed && y[i - 1] < mean && y[i] >= mean) {
      const frac = (mean - y[i - 1]) / (y[i] - y[i - 1] || 1);
      crossings.push(i - 1 + frac);
      armed = false;
    }
  }
  let period: number | null = null;
  if (crossings.length >= 2 && max - min > 0) {
    period = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1) / fs;
  }
  return {
    min,
    max,
    peakToPeak: max - min,
    offset: mean,
    rms,
    acRms,
    frequency: period ? 1 / period : null,
    period,
  };
}

export function fmt(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const a = Math.abs(value);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) return value.toExponential(2);
  return Number(value.toPrecision(digits)).toString();
}

export function toCsv(rows: (string | number)[][]): string {
  return rows
    .map((r) =>
      r
        .map((c) => {
          const s = String(c);
          const safe = /^[=+\-@]/.test(s) && typeof c === "string" ? `'${s}` : s;
          return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(","),
    )
    .join("\n");
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
