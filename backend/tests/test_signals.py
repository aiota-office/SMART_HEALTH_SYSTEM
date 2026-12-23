import numpy as np
import pytest

from app.signal_processing import dsp
from app.simulation.generators import CHANNELS, SimParams, generate


def tone(freq, fs=250, seconds=8, amp=1.0):
    return amp * np.sin(2 * np.pi * freq * np.arange(int(fs * seconds)) / fs)


@pytest.mark.parametrize("channel", list(CHANNELS))
def test_generators_are_deterministic_across_chunking(channel):
    p = SimParams(seed=7, noise=0.1)
    whole = generate(channel, 0, 600, p)
    parts = np.concatenate([generate(channel, i, 100, p) for i in range(0, 600, 100)])
    assert np.isfinite(whole).all()
    np.testing.assert_allclose(whole, parts)


def test_seed_changes_noise():
    assert not np.allclose(generate("ECG", 0, 200, SimParams(seed=1)), generate("ECG", 0, 200, SimParams(seed=2)))


def test_params_are_clamped_and_unknown_keys_ignored():
    p = SimParams().update({"heart_rate": 9999, "nonsense": 1, "noise": float("nan")})
    assert p.heart_rate == 220 and p.noise == 0.02 and not hasattr(p, "nonsense")


@pytest.mark.parametrize("bpm", [50, 80, 130])
def test_heart_rate_recovered_from_simulated_ecg(bpm):
    p = SimParams(heart_rate=bpm, noise=0.03, baseline_drift=0.1, interference=0.1)
    result = dsp.heart_metrics(generate("ECG", 0, 250 * 40, p), 250)
    assert result["heart_rate_bpm"] == pytest.approx(bpm, rel=0.02)
    assert "hrv" in result


def test_reference_ecg_is_one_millivolt_at_80_bpm():
    x = generate("ECG", 0, 2500, SimParams(noise=0))
    assert x.max() == pytest.approx(1.0, abs=0.08)


def test_lowpass_removes_high_tone_and_keeps_low():
    x = tone(3) + tone(60)
    y = dsp.butterworth(x, 250, "lowpass", high=15)
    assert np.abs(y - tone(3))[250:-250].max() < 0.02


def test_notch_attenuates_mains_only():
    y = dsp.notch(tone(10) + tone(50), 250, 50)
    f, amp = dsp.spectrum(y[500:-500], 250)
    assert amp[np.argmin(np.abs(f - 50))] < 0.05
    assert amp[np.argmin(np.abs(f - 10))] > 0.9


@pytest.mark.parametrize("cutoff", [0, -1, 125, 500])
def test_invalid_cutoffs_rejected(cutoff):
    with pytest.raises(dsp.DSPError):
        dsp.butterworth(tone(5), 250, "lowpass", high=cutoff)


def test_frequency_and_rms_of_known_sine():
    s = dsp.basic_stats(tone(7.3, amp=2), 250)
    assert s["frequency_hz"] == pytest.approx(7.3, abs=0.05)
    assert s["rms"] == pytest.approx(np.sqrt(2), rel=0.01)


def test_eeg_alpha_dominates_and_low_rate_disables_gamma():
    assert dsp.eeg_bands(tone(10), 250)["relative_power"]["alpha"] > 0.9
    assert dsp.eeg_bands(tone(10, fs=50), 50)["relative_power"]["gamma"] is None


def test_respiration_rate():
    assert dsp.respiration_rate(generate("RESP", 0, 25 * 40, SimParams(breathing_rate=18)), 25) == pytest.approx(18, abs=1)


def test_quality_flags():
    assert dsp.signal_quality(np.zeros(100), 100)["status"] == "invalid"
    assert "clipping" in dsp.signal_quality(np.clip(tone(2), -0.3, 0.3), 250, -0.3, 0.3)["issues"]


def test_sample_loss_handles_wraparound():
    assert dsp.sample_loss([1, 2, 5, 6]) == 2
    assert dsp.sample_loss([2**32 - 1, 0, 1]) == 0


def test_resample_removes_aliasing_tone():
    y = dsp.resample(tone(5) + tone(100), 250, 50)
    f, amp = dsp.spectrum(y, 50)
    assert f[np.argmax(amp)] == pytest.approx(5, abs=0.3)
    assert amp[np.argmin(np.abs(f - 0.0))] < 0.05 and np.abs(y).max() < 1.15
