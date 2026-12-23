"""Deterministic educational signal generators.

Sample n of a channel depends only on (seed, n, parameters), so the same seed reproduces the
same signal however it is chunked. These are teaching waveforms, never measurements.
"""
from dataclasses import asdict, dataclass, fields

import numpy as np


@dataclass
class SimParams:
    seed: int = 42
    heart_rate: float = 80.0
    breathing_rate: float = 15.0
    ecg_amplitude_mv: float = 1.0
    signal_frequency_hz: float = 10.0  # EEG dominant rhythm and bio-impedance drive
    amplitude: float = 1.0
    noise: float = 0.02
    baseline_drift: float = 0.0
    motion_artifact: float = 0.0
    spo2: float = 98.0
    temperature_c: float = 33.5
    gsr_us: float = 4.0
    dust_ugm3: float = 35.0
    systolic: float = 120.0
    diastolic: float = 80.0
    contraction: float = 0.6
    mains_hz: float = 50.0
    interference: float = 0.0
    clip_level: float = 0.0  # fraction of range removed, 0 = off
    packet_loss: float = 0.0
    electrode_off: bool = False
    comm_lost: bool = False

    LIMITS = {
        "heart_rate": (30, 220), "breathing_rate": (4, 60), "ecg_amplitude_mv": (0.1, 5),
        "signal_frequency_hz": (0.5, 45), "amplitude": (0, 3), "noise": (0, 1), "baseline_drift": (0, 1),
        "motion_artifact": (0, 1), "spo2": (70, 100), "temperature_c": (25, 42), "gsr_us": (0.5, 30),
        "dust_ugm3": (0, 1000), "systolic": (70, 220), "diastolic": (40, 130), "contraction": (0, 1),
        "mains_hz": (50, 60), "interference": (0, 3), "clip_level": (0, 0.9), "packet_loss": (0, 0.9),
    }

    def update(self, values: dict) -> "SimParams":
        names = {f.name: f.type for f in fields(self)}
        for key, value in values.items():
            if key not in names:
                continue
            current = getattr(self, key)
            if isinstance(current, bool):
                setattr(self, key, bool(value))
                continue
            number = float(value)
            if not np.isfinite(number):
                continue
            lo, hi = self.LIMITS.get(key, (0, 2**31 - 1))
            number = min(hi, max(lo, number))
            setattr(self, key, int(number) if isinstance(current, int) else number)
        return self

    def as_dict(self) -> dict:
        return asdict(self)


# channel: (sample rate Hz, unit, typical full-scale used for noise and clipping)
CHANNELS: dict[str, tuple[float, str, float]] = {
    "ECG": (250, "mV", 1.0),
    "EEG": (250, "uV", 50.0),
    "EMG": (500, "mV", 1.0),
    "EOG": (100, "uV", 250.0),
    "PCG": (1000, "rel", 1.0),
    "PPG": (100, "rel", 1.0),
    "RESP": (25, "rel", 1.0),
    "GSR": (10, "uS", 4.0),
    "TEMP": (2, "degC", 2.0),
    "NIBP": (50, "mmHg", 120.0),
    "BIOZ": (50, "ohm", 500.0),
    "DUST": (1, "ug/m3", 35.0),
    "HHI": (500, "rel", 1.0),
}


def _hash_noise(seed: int, n: np.ndarray, salt: int) -> np.ndarray:
    """Standard-normal noise addressed by sample index (SplitMix64 + Box-Muller)."""
    def mix(v):
        v = (v + np.uint64(0x9E3779B97F4A7C15))
        v = (v ^ (v >> np.uint64(30))) * np.uint64(0xBF58476D1CE4E5B9)
        v = (v ^ (v >> np.uint64(27))) * np.uint64(0x94D049BB133111EB)
        return v ^ (v >> np.uint64(31))

    with np.errstate(over="ignore"):
        base = n.astype(np.uint64) * np.uint64(2) + np.uint64((seed * 1_000_003 + salt) % 2**63) * np.uint64(2654435761)
        u1 = (mix(base) >> np.uint64(11)).astype(float) / 2**53
        u2 = (mix(base + np.uint64(1)) >> np.uint64(11)).astype(float) / 2**53
    return np.sqrt(-2 * np.log(np.maximum(u1, 1e-12))) * np.cos(2 * np.pi * u2)


def _g(phase, centre, width):
    d = (phase - centre + 0.5) % 1.0 - 0.5
    return np.exp(-0.5 * (d / width) ** 2)


def _clean(channel: str, t: np.ndarray, n: np.ndarray, p: SimParams) -> np.ndarray:
    beat = (t * p.heart_rate / 60.0) % 1.0
    breath = 2 * np.pi * t * p.breathing_rate / 60.0
    if channel == "ECG":
        wave = (0.12 * _g(beat, 0.18, 0.025) - 0.12 * _g(beat, 0.335, 0.010) + 1.0 * _g(beat, 0.36, 0.011)
                - 0.22 * _g(beat, 0.388, 0.010) + 0.28 * _g(beat, 0.62, 0.045))
        return wave * p.ecg_amplitude_mv
    if channel == "EEG":
        f = p.signal_frequency_hz
        return p.amplitude * (22 * np.sin(2 * np.pi * f * t) * (1 + 0.35 * np.sin(2 * np.pi * 0.23 * t))
                              + 8 * np.sin(2 * np.pi * 5.5 * t + 1.1) + 6 * np.sin(2 * np.pi * 2.1 * t + 0.4)
                              + 4 * np.sin(2 * np.pi * 19 * t + 2.0) + 2 * _hash_noise(p.seed, n, 11))
    if channel in ("EMG", "HHI"):
        active = 0.5 * (1 + np.tanh(6 * np.sin(2 * np.pi * t / 4.0)))
        env = 0.04 + p.contraction * active
        return p.amplitude * env * _hash_noise(p.seed, n, 23) * 0.4
    if channel == "EOG":
        blink = 220 * _g((t / 3.7) % 1.0, 0.5, 0.02)
        gaze = 90 * np.tanh(5 * np.sin(2 * np.pi * t / 6.0))
        return p.amplitude * (blink + gaze)
    if channel == "PCG":
        s1 = _g(beat, 0.37, 0.022) * np.sin(2 * np.pi * 55 * t)
        s2 = 0.7 * _g(beat, 0.70, 0.016) * np.sin(2 * np.pi * 90 * t)
        return p.amplitude * (s1 + s2)
    if channel == "PPG":
        pulse = _g(beat, 0.50, 0.075) + 0.35 * _g(beat, 0.75, 0.09)
        return p.amplitude * pulse * (1 + 0.04 * np.sin(breath))
    if channel == "RESP":
        return p.amplitude * np.sin(breath)
    if channel == "GSR":
        event = ((t + 7.0) % 20.0)
        response = np.where(event < 12, (1 - np.exp(-event / 0.8)) * np.exp(-event / 4.0), 0)
        return p.gsr_us * (1 + 0.04 * np.sin(2 * np.pi * t / 53)) + 0.9 * p.amplitude * response
    if channel == "TEMP":
        return p.temperature_c + 0.08 * np.sin(2 * np.pi * t / 90)
    if channel == "NIBP":
        # Illustrative 40 s oscillometric cycle: inflate, then deflate with pressure pulses.
        c = t % 40.0
        peak = p.systolic + 30
        cuff = np.where(c < 8, peak * c / 8, np.maximum(0, peak - (c - 8) * (peak - 40) / 28))
        mean_p = p.diastolic + (p.systolic - p.diastolic) / 3
        osc = 2.5 * np.exp(-0.5 * ((cuff - mean_p) / (0.45 * (p.systolic - p.diastolic))) ** 2)
        return np.where((c >= 8) & (c < 36), cuff + osc * _g(beat, 0.5, 0.09), np.where(c < 8, cuff, 0))
    if channel == "BIOZ":
        return 500 * p.amplitude + 1.5 * np.sin(breath) + 0.4 * _g(beat, 0.5, 0.09)
    if channel == "DUST":
        return np.maximum(0, p.dust_ugm3 * (1 + 0.15 * np.sin(2 * np.pi * t / 120)))
    raise KeyError(channel)


def generate(channel: str, start: int, count: int, p: SimParams) -> np.ndarray:
    fs, _, scale = CHANNELS[channel]
    n = np.arange(start, start + count, dtype=np.int64)
    t = n / fs
    if p.electrode_off and channel in ("ECG", "EEG", "EMG", "EOG", "GSR", "BIOZ", "HHI"):
        return 0.01 * scale * _hash_noise(p.seed, n, 3) * p.noise
    x = _clean(channel, t, n, p)
    salt = sum(map(ord, channel))
    slow = channel in ("TEMP", "DUST", "GSR", "BIOZ", "NIBP")
    x = x + p.noise * scale * (0.01 if slow else 1.0) * _hash_noise(p.seed, n, salt)
    if not slow:
        x = x + p.baseline_drift * scale * np.sin(2 * np.pi * 0.21 * t)
        burst = 0.5 * (1 + np.tanh(8 * (np.sin(2 * np.pi * t / 5.3) - 0.8)))
        x = x + p.motion_artifact * scale * burst * np.sin(2 * np.pi * 3.1 * t)
        if p.mains_hz < fs / 2:
            x = x + p.interference * scale * 0.3 * np.sin(2 * np.pi * p.mains_hz * t)
    if p.clip_level > 0:
        limit = scale * p.ecg_amplitude_mv if channel == "ECG" else scale
        limit *= (1 - p.clip_level)
        centre = float(np.median(x)) if slow else 0.0
        x = np.clip(x, centre - limit, centre + limit)
    return x
