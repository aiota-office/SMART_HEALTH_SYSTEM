# AIOTA serial frame format (v1)

Newline-terminated ASCII at 115200 bps. `CS` is the XOR of every character between `$` and `*`, two hex digits.

| Frame | Fields |
|---|---|
| `$AW1` waveform | device, type, sequence, millis, sample_rate, unit, `s1;s2;...` |
| `$AS1` scalar | device, type, sequence, millis, key, value, unit, status |
| `$AE1` event | device, level, message |

Raw waveforms are ADC counts (`unit = adc`). Converting them to physical units needs a validated calibration profile.

Bandwidth: 250 Hz ECG is about 1.5 kB/s and needs 115200 bps. At 9600 bps (about 960 B/s) send scalars or a
reduced-rate waveform only. 24-bit 8 kSPS raw data (24 kB/s before framing) cannot pass through 9600 bps.

The server parser is `backend/app/acquisition/protocol.py`; its tests cover the checksum and field rules.
