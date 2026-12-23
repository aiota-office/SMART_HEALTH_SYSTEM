/** Fixed-size sample buffer: memory never grows however long the lab session runs. */
export class Ring {
  readonly data: Float32Array;
  write = 0;
  total = 0;
  /** Mode reported by the source of the newest samples. */
  mode: "simulation" | "hardware" = "simulation";

  constructor(
    readonly fs: number,
    readonly unit: string,
    seconds = 30,
  ) {
    this.data = new Float32Array(Math.max(16, Math.ceil(fs * seconds)));
  }

  push(values: ArrayLike<number>): void {
    const n = this.data.length;
    for (let i = 0; i < values.length; i++) {
      this.data[this.write] = values[i];
      this.write = (this.write + 1) % n;
    }
    this.total += values.length;
  }

  get size(): number {
    return Math.min(this.total, this.data.length);
  }

  /** The newest `count` samples, oldest first. */
  latest(count: number): Float32Array {
    const n = Math.min(Math.max(0, Math.floor(count)), this.size);
    const out = new Float32Array(n);
    const len = this.data.length;
    const start = (this.write - n + len) % len;
    for (let i = 0; i < n; i++) out[i] = this.data[(start + i) % len];
    return out;
  }
}
