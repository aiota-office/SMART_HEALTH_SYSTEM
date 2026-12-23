"""Signal processing used by analytics, reports and live scalar estimation.

Every function takes the real sampling rate and rejects cutoffs that rate cannot support.
Results are educational estimates, not clinical measurements.
"""
import numpy as np
from scipy import signal


class DSPError(ValueError):
    pass


def _array(x, minimum: int = 2) -> np.ndarray:
    a = np.asarray(x, dtype=float)
    if a.ndim != 1 or a.size < minimum:
        raise DSPError(f"Need at least {minimum} samples in a one-dimensional signal")
    if not np.all(np.isfinite(a)):
        raise DSPError("Signal contains NaN or infinite values")
    return a


def _check(fs: float, *cutoffs: float) -> None:
    if not fs > 0:
        raise DSPError("Sampling rate must be positive")
    for c in cutoffs:
        if not 0 < c < fs / 2:
            raise DSPError(f"Cutoff {c} Hz must be between 0 and Nyquist ({fs / 2:g} Hz)")


def butterworth(x, fs: float, kind: str, low: float | None = None, high: float | None = None, order: int = 4):
    """kind: lowpass (uses high), highpass (uses low) or bandpass (both). Zero-phase."""
    a = _array(x, 16)
    if kind == "lowpass" and high is not None:
        _check(fs, high)
        wn = high
    elif kind == "highpass" and low is not None:
        _check(fs, low)
        wn = low
    elif kind == "bandpass" and low is not None and high is not None:
        _check(fs, low, high)
        if low >= high:
            raise DSPError("Low cutoff must be below high cutoff")
        wn = [low, high]
    else:
        raise DSPError("Filter needs the cutoff frequencies matching its type")
    sos = signal.butter(order, wn, btype=kind, fs=fs, output="sos")
    return signal.sosfiltfilt(sos, a, padlen=min(a.size - 1, 3 * (2 * len(sos) + 1)))


def notch(x, fs: float, freq: float = 50.0, q: float = 30.0):
    a = _array(x, 16)
    _check(fs, freq)
    b, den = signal.iirnotch(freq, q, fs=fs)
    return signal.filtfilt(b, den, a, padlen=min(a.size - 1, 9))


def moving_average(x, window: int = 5):
    a = _array(x)
    if not 1 <= window <= a.size:
        raise DSPError("Window must be between 1 and the signal length")
    return np.convolve(np.pad(a, (window // 2, window - 1 - window // 2), mode="edge"),
                       np.ones(window) / window, mode="valid")


def remove_dc(x):
    a = _array(x)
    return a - a.mean()


def baseline_correct(x, fs: float, window_s: float = 0.8):
    a = _array(x)
    size = max(3, int(fs * window_s) | 1)
    size = min(size, a.size if a.size % 2 else a.size - 1)
    return a - signal.medfilt(a, size) if size >= 3 else remove_dc(a)


def normalize(x):
    a = remove_dc(x)
    peak = np.abs(a).max()
    return a / peak if peak else a


def resample(x, fs_in: float, fs_out: float):
    """Polyphase resampling with its built-in anti-alias filter."""
    a = _array(x, 8)
    if fs_in <= 0 or fs_out <= 0:
        raise DSPError("Sampling rates must be positive")
    from fractions import Fraction

    ratio = Fraction(fs_out / fs_in).limit_denominator(1000)
    return signal.resample_poly(a, ratio.numerator, ratio.denominator)


def psd(x, fs: float):
    a = _array(x, 8)
    _check(fs)
    return signal.welch(a, fs=fs, nperseg=min(a.size, int(fs * 4) or 8))


def spectrum(x, fs: float):
    a = remove_dc(x)
    _check(fs)
    win = np.hanning(a.size)
    amp = np.abs(np.fft.rfft(a * win)) * 2 / win.sum()
    return np.fft.rfftfreq(a.size, 1 / fs), amp


def dominant_frequency(x, fs: float) -> float | None:
    f, amp = spectrum(x, fs)
    if amp.size < 3 or amp[1:].max() < 1e-9:
        return None
    i = int(np.argmax(amp[1:])) + 1
    if 0 < i < amp.size - 1:  # parabolic interpolation of the peak bin
        l, c, r = amp[i - 1], amp[i], amp[i + 1]
        d = l - 2 * c + r
        if d:
            return float((i + 0.5 * (l - r) / d) * fs / a_size(x))
    return float(f[i])


def a_size(x) -> int:
    return np.asarray(x).size


def basic_stats(x, fs: float, clip_low: float | None = None, clip_high: float | None = None) -> dict:
    a = _array(x)
    freq = dominant_frequency(a, fs)
    lo, hi = float(a.min()), float(a.max())
    out = {
        "samples": int(a.size),
        "duration_s": round(a.size / fs, 3),
        "mean_offset": float(a.mean()),
        "minimum": lo,
        "maximum": hi,
        "peak_to_peak": hi - lo,
        "rms": float(np.sqrt(np.mean(a**2))),
        "frequency_hz": freq,
        "period_s": 1 / freq if freq else None,
    }
    if clip_low is not None and clip_high is not None:
        out["clipped_fraction"] = float(np.mean((a <= clip_low) | (a >= clip_high)))
    return out


def noise_estimate(x) -> float:
    """Robust high-frequency noise sigma from the second difference."""
    a = _array(x, 4)
    d = np.diff(a, 2)
    return float(np.median(np.abs(d - np.median(d))) * 1.4826 / np.sqrt(6))


def signal_quality(x, fs: float, clip_low: float | None = None, clip_high: float | None = None) -> dict:
    a = _array(x, 4)
    issues = []
    span = float(a.max() - a.min())
    if span < 1e-6:
        issues.append("flatline")
    if clip_low is not None and clip_high is not None and np.mean((a <= clip_low) | (a >= clip_high)) > 0.02:
        issues.append("clipping")
    if span and noise_estimate(a) / span > 0.08:
        issues.append("noisy")
    status = "invalid" if "flatline" in issues else "poor" if issues else "valid"
    return {"status": status, "issues": issues}


def sample_loss(sequences: list[int], modulo: int = 2**32) -> int:
    """Number of packets missing from an ordered list of sequence numbers."""
    lost = 0
    for prev, cur in zip(sequences, sequences[1:]):
        gap = (cur - prev) % modulo
        if 1 < gap < modulo // 2:
            lost += gap - 1
    return lost


def r_peaks(ecg, fs: float) -> np.ndarray:
    """Pan-Tompkins style detector: band-pass, derivative energy, integration, threshold."""
    a = _array(ecg, int(fs * 1.5))
    high = min(20.0, fs * 0.45)
    band = butterworth(a, fs, "bandpass", 5.0, high, order=2)
    energy = moving_average(np.gradient(band) ** 2, max(1, int(0.12 * fs)))
    if energy.max() <= 0:
        return np.array([], dtype=int)
    threshold = 0.3 * np.percentile(energy, 98)
    candidates, _ = signal.find_peaks(energy, height=threshold, distance=max(1, int(0.3 * fs)))
    half = max(1, int(0.08 * fs))
    peaks = []
    for c in candidates:
        lo, hi = max(0, c - half), min(a.size, c + half + 1)
        peaks.append(lo + int(np.argmax(a[lo:hi])))
    return np.unique(peaks).astype(int)


def heart_metrics(ecg, fs: float) -> dict:
    peaks = r_peaks(ecg, fs)
    if peaks.size < 3:
        return {"r_peaks": peaks.tolist(), "heart_rate_bpm": None, "rr_s": [],
                "note": "Not enough beats detected"}
    rr = np.diff(peaks) / fs
    rr = rr[(rr > 0.25) & (rr < 2.5)]
    if rr.size < 2:
        return {"r_peaks": peaks.tolist(), "heart_rate_bpm": None, "rr_s": [], "note": "RR intervals implausible"}
    out = {"r_peaks": peaks.tolist(), "rr_s": np.round(rr, 4).tolist(),
           "heart_rate_bpm": float(60 / np.median(rr))}
    if peaks[-1] - peaks[0] >= 30 * fs:
        out["hrv"] = {"sdnn_ms": float(np.std(rr, ddof=1) * 1000),
                      "rmssd_ms": float(np.sqrt(np.mean(np.diff(rr) ** 2)) * 1000)}
    else:
        out["hrv_note"] = "HRV needs at least 30 s of beats"
    return out


EEG_BANDS = {"delta": (0.5, 4), "theta": (4, 8), "alpha": (8, 13), "beta": (13, 30), "gamma": (30, 45)}


def eeg_bands(x, fs: float) -> dict:
    f, p = psd(x, fs)
    total_mask = (f >= 0.5) & (f <= 45)
    total = float(p[total_mask].sum())
    bands = {}
    for name, (lo, hi) in EEG_BANDS.items():
        if hi >= fs / 2:
            bands[name] = None  # acquisition bandwidth does not support this band
            continue
        bands[name] = float(p[(f >= lo) & (f < hi)].sum() / total) if total else 0.0
    artifacts = []
    a = remove_dc(x)
    if np.abs(a).max() > 6 * (np.std(a) or 1):
        artifacts.append("large transient (blink or movement)")
    if total and p[(f >= 48) & (f <= 62)].sum() > 0.3 * total:
        artifacts.append("mains interference")
    return {"relative_power": bands, "artifacts": artifacts}


def emg_envelope(x, fs: float, window_s: float = 0.1):
    a = remove_dc(x)
    w = max(1, min(a.size, int(fs * window_s)))
    return np.sqrt(moving_average(a**2, w))


def emg_metrics(x, fs: float) -> dict:
    env = emg_envelope(x, fs)
    rest, peak = float(np.percentile(env, 10)), float(np.percentile(env, 95))
    return {"rms": float(np.sqrt(np.mean(remove_dc(x) ** 2))), "rest_level": rest, "contraction_level": peak,
            "contraction_to_rest": peak / rest if rest > 0 else None,
            "relative_intensity": float(env[-1] / peak) if peak else 0.0}


def eog_events(x, fs: float) -> dict:
    a = butterworth(x, fs, "lowpass", high=min(10.0, fs * 0.45))
    a = a - np.median(a)
    scale = np.abs(a).max()
    if scale < 1e-9:
        return {"blinks_s": [], "movements_s": []}
    peaks, _ = signal.find_peaks(a, height=0.45 * scale, distance=int(0.3 * fs) or 1,
                                 width=(max(1, int(0.03 * fs)), max(2, int(0.45 * fs))))
    widths = signal.peak_widths(a, peaks, rel_height=0.5)[0] / fs if peaks.size else []
    blinks = [round(p / fs, 3) for p, w in zip(peaks, widths) if w < 0.3]
    moves, _ = signal.find_peaks(np.abs(np.gradient(a)), height=0.6 * np.abs(np.gradient(a)).max(),
                                 distance=int(0.5 * fs) or 1)
    return {"blinks_s": blinks, "movements_s": [round(m / fs, 3) for m in moves]}


def gsr_metrics(microsiemens, fs: float) -> dict:
    a = _array(microsiemens)
    base = float(np.percentile(a, 20))
    rises, _ = signal.find_peaks(a, prominence=max(0.05, 0.02 * abs(base)), distance=int(fs) or 1)
    return {"baseline_uS": base, "mean_uS": float(a.mean()), "response_events": int(rises.size),
            "resistance_kohm": float(1000 / a.mean()) if a.mean() > 0 else None}


def respiration_rate(x, fs: float) -> float | None:
    a = remove_dc(x)
    if a.size < fs * 8:
        return None
    y = butterworth(a, fs, "bandpass", 0.08, min(1.0, fs * 0.45), order=2)
    if np.ptp(y) < 1e-6:
        return None
    peaks, _ = signal.find_peaks(y, prominence=0.25 * np.ptp(y), distance=int(fs * 1.2) or 1)
    if peaks.size < 2:
        return None
    return float(60 * fs / np.median(np.diff(peaks)))


def apply_chain(x, fs: float, steps: list[dict]) -> np.ndarray:
    """Run a user-selected list of filters, e.g. [{"type":"notch","freq":50}]."""
    y = _array(x)
    for s in steps:
        t = s.get("type")
        if t in ("lowpass", "highpass", "bandpass"):
            y = butterworth(y, fs, t, s.get("low"), s.get("high"), int(s.get("order", 4)))
        elif t == "notch":
            y = notch(y, fs, float(s.get("freq", 50)))
        elif t == "moving_average":
            y = moving_average(y, int(s.get("window", 5)))
        elif t == "dc":
            y = remove_dc(y)
        elif t == "baseline":
            y = baseline_correct(y, fs)
        elif t == "normalize":
            y = normalize(y)
        else:
            raise DSPError(f"Unknown filter type: {t}")
    return y
