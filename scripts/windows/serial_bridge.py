"""Windows native serial bridge: COM port -> MQTT, for when the backend runs inside Docker.

Docker Desktop on Windows cannot pass COM ports into Linux containers, so this small program runs on
Windows itself, reads the Arduino's newline-delimited JSON and publishes each line unchanged to
  aiota/healthlab/v1/devices/<device>/reading
The backend validates it with the same sensor adapters as a direct USB connection.

Before first use: register <device> under IoT Devices and create a Mosquitto account with the same name.

  .\\.venv\\Scripts\\python scripts\\windows\\serial_bridge.py --port COM5 --device bridge-com5 ^
      --mqtt-host localhost --mqtt-user bridge-com5 --mqtt-password <password>
"""
import argparse
import json
import sys
import time

import paho.mqtt.client as mqtt
import serial
from serial.tools import list_ports

TOPIC = "aiota/healthlab/v1/devices/{device}/reading"


def main() -> int:
    ap = argparse.ArgumentParser(description="Forward Arduino JSON readings from a COM port to MQTT.")
    ap.add_argument("--port", help="COM port, e.g. COM5 (omit to list ports)")
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--device", required=False, help="Registered device id (letters, digits, - and _)")
    ap.add_argument("--mqtt-host", default="localhost")
    ap.add_argument("--mqtt-port", type=int, default=1883)
    ap.add_argument("--mqtt-user", default="")
    ap.add_argument("--mqtt-password", default="")
    a = ap.parse_args()

    if not a.port or not a.device:
        print("Available serial ports:")
        for p in list_ports.comports():
            print(f"  {p.device:8} {p.description}")
        print("\nUsage: serial_bridge.py --port COM5 --device bridge-com5 --mqtt-user ... --mqtt-password ...")
        return 1

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"bridge-{a.device}")
    if a.mqtt_user:
        client.username_pw_set(a.mqtt_user, a.mqtt_password)
    client.reconnect_delay_set(1, 30)
    client.connect_async(a.mqtt_host, a.mqtt_port)
    client.loop_start()
    topic = TOPIC.format(device=a.device)
    sent = skipped = 0
    print(f"Bridging {a.port} @ {a.baud} -> mqtt://{a.mqtt_host}:{a.mqtt_port}/{topic}  (Ctrl+C to stop)")
    try:
        while True:
            try:
                with serial.Serial(a.port, a.baud, timeout=1) as link:
                    print(f"Opened {a.port}")
                    while True:
                        raw = link.readline().decode("utf-8", errors="replace").strip()
                        if not raw:
                            continue
                        try:
                            ok = isinstance(json.loads(raw), dict)
                        except json.JSONDecodeError:
                            ok = False
                        if not ok:
                            skipped += 1
                            print(f"  text: {raw[:120]}")
                            continue
                        client.publish(topic, raw, qos=0)
                        sent += 1
                        if sent % 10 == 0:
                            print(f"  forwarded {sent} readings ({skipped} text lines skipped)")
            except (serial.SerialException, OSError) as exc:
                print(f"Serial error: {exc}. Retrying in 2 s (no data is substituted).", file=sys.stderr)
                time.sleep(2)
    except KeyboardInterrupt:
        pass
    finally:
        client.loop_stop()
        client.disconnect()
    print(f"Stopped. Forwarded {sent} readings.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
