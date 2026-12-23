"""Publishes clearly labelled SIMULATED data as an MQTT device, to test the pipeline without hardware.

Register the device id in the app first. Usage:
  python scripts/simulated_mqtt_device.py --host localhost --device node-001
"""
import argparse
import json
import sys
import time
from pathlib import Path

import paho.mqtt.client as mqtt

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app.acquisition.protocol import TOPIC_PREFIX  # noqa: E402
from app.simulation.generators import SimParams, generate  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--host", default="localhost")
    ap.add_argument("--port", type=int, default=1883)
    ap.add_argument("--device", default="node-001")
    ap.add_argument("--username", default="")
    ap.add_argument("--password", default="")
    ap.add_argument("--seconds", type=float, default=0, help="0 = until Ctrl+C")
    args = ap.parse_args()

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"sim-{args.device}")
    if args.username:
        client.username_pw_set(args.username, args.password)
    client.connect(args.host, args.port)
    client.loop_start()
    params, index, seq, started = SimParams(), 0, 0, time.monotonic()
    base = {"schema_version": 1, "device_id": args.device, "mode": "simulation"}

    def send(kind: str, body: dict):
        client.publish(f"{TOPIC_PREFIX}/{args.device}/{kind}", json.dumps(body))

    try:
        while not args.seconds or time.monotonic() - started < args.seconds:
            x = generate("ECG", index, 50, params)
            index += 50
            seq += 1
            send("waveform", {**base, "sensor_id": "sim-ecg", "sensor_type": "ECG", "sequence": seq,
                              "sample_rate": 250, "unit": "mV", "samples": [round(float(v), 4) for v in x]})
            if seq % 5 == 0:
                send("telemetry", {**base, "sensor_id": "sim-hr", "sensor_type": "HR", "sequence": seq // 5,
                                   "measurements": {"heart_rate": {"value": params.heart_rate, "unit": "bpm"}}})
                send("status", {"schema_version": 1, "device_id": args.device, "firmware_version": "sim-0.1.0",
                                "uptime_s": int(time.monotonic() - started)})
            time.sleep(0.2)
    except KeyboardInterrupt:
        pass
    client.loop_stop()
    client.disconnect()
    print(f"Published {seq} waveform batches as {args.device} (simulation)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
