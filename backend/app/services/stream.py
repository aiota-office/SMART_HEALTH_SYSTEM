"""One simulation stream per WebSocket client, so students never disturb each other."""
import numpy as np

from ..signal_processing import dsp
from ..simulation.generators import CHANNELS, SimParams, generate

TICK = 0.1
FAULT_EXTRAS = ("garbled", "frozen", "gain_error", "quantise_bits")


class SimStream:
    def __init__(self):
        self.params = SimParams()
        self.channels: list[str] = ["ECG"]
        self.fault: dict = {}
        self.index = {c: 0 for c in CHANNELS}
        self.carry = {c: 0.0 for c in CHANNELS}
        self.history: dict[str, np.ndarray] = {}
        self.frozen: dict[str, np.ndarray] = {}
        self.seq = 0
        self.ticks = 0
        self.lost = 0
        self.rng = np.random.default_rng(42)

    def configure(self, params: dict) -> None:
        old_seed = self.params.seed
        self.params.update(params)
        if self.params.seed != old_seed:
            self.restart()

    def restart(self) -> None:
        self.index = {c: 0 for c in CHANNELS}
        self.carry = {c: 0.0 for c in CHANNELS}
        self.history.clear()
        self.frozen.clear()
        self.rng = np.random.default_rng(self.params.seed)

    def _effective(self) -> SimParams:
        p = SimParams(**self.params.as_dict())
        p.update({k: v for k, v in self.fault.items() if k not in FAULT_EXTRAS})
        return p

    def tick(self, dt: float = TICK) -> list[dict]:
        p = self._effective()
        self.seq += 1
        self.ticks += 1
        messages: list[dict] = []
        if p.comm_lost:
            return messages
        for ch in self.channels:
            if ch not in CHANNELS:
                continue  # hardware-only channel
            fs, unit, scale = CHANNELS[ch]
            exact = fs * dt + self.carry[ch]
            count = int(exact)
            self.carry[ch] = exact - count
            if not count:
                continue
            x = generate(ch, self.index[ch], count, p)
            self.index[ch] += count
            if self.fault.get("gain_error"):
                x = x * self.fault["gain_error"]
            if self.fault.get("quantise_bits"):
                step = 2 * scale / 2 ** self.fault["quantise_bits"]
                x = np.round(x / step) * step
            if self.fault.get("frozen"):
                x = self.frozen.setdefault(ch, np.full(count, x[0]))[:count]
            if self.fault.get("garbled"):
                if self.rng.random() < 0.85:
                    continue
                x = self.rng.uniform(-4 * scale, 4 * scale, count)
            if p.packet_loss and self.rng.random() < p.packet_loss:
                self.lost += 1
                continue
            keep = int(fs * 30)
            self.history[ch] = np.concatenate([self.history.get(ch, np.empty(0)), x])[-keep:]
            messages.append({"type": "waveform", "channel": ch, "fs": fs, "unit": unit,
                             "samples": np.round(x, 4).tolist(), "seq": self.seq, "mode": "simulation"})
        if self.ticks % 10 == 0:
            messages.append(self.scalars(p))
            messages.append(self.simulated_mlx(p))
        return messages

    def simulated_mlx(self, p: SimParams) -> dict:
        """A reading in the MLX90614 firmware format, generated and labelled as simulation."""
        t0 = self.ticks / 10
        surface = generate("TEMP", int(t0 * 4), 20, p)  # 20 samples at 4 Hz, like the firmware buffer
        surface = surface + self.rng.normal(0, 0.02, surface.size)
        lo, hi, mean = float(surface.min()), float(surface.max()), float(surface.mean())
        data = {"sensor": "MLX90614", "ambient_c": round(26.5 + 0.3 * np.sin(t0 / 120), 2), "surface_c": round(mean, 2),
                "surface_f": round(mean * 1.8 + 32, 2), "minimum_c": round(lo, 2), "maximum_c": round(hi, 2),
                "variation_c": round(round(hi, 2) - round(lo, 2), 2), "stable": hi - lo < 0.2, "warmed_up": t0 >= 10, "samples": 20}
        return {"type": "sensor_reading", "sensor": "MLX90614", "sensor_uid": "temp-001", "device_id": "simulator",
                "mode": "simulation", "seq": self.seq, "data": data}

    def _estimate(self, channel: str, min_s: float, fn):
        x = self.history.get(channel)
        if x is None or x.size < CHANNELS[channel][0] * min_s:
            return None
        try:
            return fn(x[-int(CHANNELS[channel][0] * 20):], CHANNELS[channel][0])
        except dsp.DSPError:
            return None

    def scalars(self, p: SimParams) -> dict:
        """Heart and breathing rate are estimated from the waveform when one is streaming,
        otherwise reported from the simulator settings. All are labelled simulation."""
        def item(value, unit, source):
            return {"value": None if value is None else round(float(value), 1), "unit": unit,
                    "quality": "valid" if value is not None else "invalid", "source": source}

        hr = self._estimate("ECG", 4, lambda x, fs: dsp.heart_metrics(x, fs)["heart_rate_bpm"])
        rr = self._estimate("RESP", 12, dsp.respiration_rate)
        off = p.electrode_off
        values = {
            "heart_rate": item(None if off else hr or p.heart_rate, "bpm", "ECG R-peaks" if hr else "simulator setting"),
            "spo2": item(p.spo2, "%", "simulator setting"),
            "respiration_rate": item(rr or p.breathing_rate, "br/min", "waveform" if rr else "simulator setting"),
            "temperature": item(p.temperature_c, "degC", "simulator setting"),
            "gsr": item(None if off else p.gsr_us, "uS", "simulator setting"),
        }
        return {"type": "scalars", "mode": "simulation", "values": values, "lost_packets": self.lost}
