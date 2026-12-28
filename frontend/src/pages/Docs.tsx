import { BookOpen, ExternalLink } from "lucide-react";
import { useState } from "react";
import { Card, Note, PageHeader, Tabs } from "../components/ui";

const PIPELINE = ["Biomedical sensors", "ATmega2560", "UART / USB serial", "ESP32", "Wi-Fi / MQTT", "Mosquitto on Raspberry Pi", "FastAPI acquisition", "Validation and DSP", "SQLite (WAL) waveform chunks", "WebSocket", "React app on touchscreen, laptop or tablet"];

const SECTIONS = {
  architecture: (
    <div className="space-y-4">
      <Card title="Acquisition pipeline">
        <ol className="flex flex-wrap items-center gap-2 text-sm">
          {PIPELINE.map((p, i) => <li key={p} className="flex items-center gap-2"><span className="rounded-lg border border-line bg-bg-2 px-2.5 py-1.5">{p}</span>{i < PIPELINE.length - 1 && <span className="text-accent">→</span>}</li>)}
        </ol>
        <p className="mt-3 text-sm text-mute">Development shortcut: sensor → ATmega2560 → USB serial → computer running the server (IoT Devices → Direct USB serial).</p>
      </Card>
      <Card title="Operating modes">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li><b>Simulation</b> — server-side deterministic generators, one independent stream per browser. Always labelled.</li>
          <li><b>Direct USB serial</b> — frames from a Mega are read by the server (PySerial).</li>
          <li><b>MQTT wireless</b> — ESP32 gateways publish JSON to Mosquitto; the server subscribes.</li>
          <li><b>Recorded playback</b> — Recording and Playback page.</li>
          <li><b>Virtual fault simulation</b> — Fault Simulation Lab; affects simulated data only.</li>
        </ul>
        <p className="mt-2 text-sm text-mute">Serial and MQTT both appear as “Hardware” mode in the header. Only data from registered devices is accepted.</p>
      </Card>
    </div>
  ),
  protocol: (
    <Card title="Communication protocol (v1)">
      <p className="text-sm">MQTT topics: <code className="font-mono">aiota/healthlab/v1/devices/&#123;device_id&#125;/telemetry | waveform | status | events | config</code></p>
      <pre className="mt-3 overflow-auto rounded-xl border border-line bg-code p-3 font-mono text-xs">{`waveform: { "schema_version": 1, "device_id": "node-001", "sensor_id": "node-001-ecg",
  "sensor_type": "ECG", "sequence": 42, "mode": "hardware", "sample_rate": 250,
  "channel_count": 1, "adc_resolution_bits": 10, "unit": "adc",
  "samples": [512, 515, ...] }        // or "samples_b64" (int16 LE) with "scale"`}</pre>
      <p className="mt-3 text-sm">Serial frames: <code className="font-mono">$AW1,…*CS</code> waveform batches, <code className="font-mono">$AS1,…*CS</code> scalars, <code className="font-mono">$AE1,…*CS</code> events, XOR checksum. Full specification: firmware/shared_protocol/README.md.</p>
      <Note tone="warn">A 9600 bps Bluetooth UART carries about 960 bytes/s: scalars or reduced-rate waveforms only. Full-rate 24-bit 8 kSPS data needs a much faster link.</Note>
    </Card>
  ),
  firmware: (
    <Card title="Firmware">
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li><code className="font-mono">firmware/atmega2560</code> — configurable node: nonblocking sampling, heartbeat, watchdog, I²C timeout.</li>
        <li><code className="font-mono">firmware/esp32</code> — UART-to-MQTT gateway with bounded buffer and nonblocking reconnect. Copy include/secrets.example.h to secrets.h.</li>
        <li><code className="font-mono">firmware/sensor_examples/*</code> — one PlatformIO project per sensor.</li>
      </ul>
      <pre className="mt-3 rounded-xl border border-line bg-code p-3 font-mono text-xs">{`pip install platformio
pio run -d firmware/sensor_examples/dfrobot_ecg -t upload
pio device monitor -b 115200`}</pre>
      <Note tone="warn">Level-shift Mega TX (5 V) before an ESP32 RX pin. Verify each SKU and board revision before wiring.</Note>
    </Card>
  ),
  safety: (
    <Card title="Biomedical safety">
      <ul className="list-disc space-y-2 pl-5 text-sm">
        <li>This is an educational platform. It is not certified as a medical device and makes no claim of clinical accuracy.</li>
        <li>ECG, EEG, EMG, EOG, GSR and bio-impedance on people require appropriately isolated acquisition hardware and verified electrical safety. USB power, a battery alone or an MCB does not by itself guarantee patient safety.</li>
        <li>Never connect electrodes to a person while the circuit is linked to mains-powered equipment (including a laptop on its charger) without rated isolation.</li>
        <li>Human–human interface and any electrical stimulation are simulation-only. Never build a stimulation circuit from mains (220 V) or any improvised source.</li>
        <li>Software cannot replace or bypass physical safety controls.</li>
      </ul>
    </Card>
  ),
  deployment: (
    <Card title="Deployment and API">
      <p className="text-sm">See docs/deployment in the repository for Windows development, Raspberry Pi (Docker or native systemd), kiosk mode, backups and HTTPS/VPN remote access.</p>
      <a href="/api/docs" target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center gap-2 text-accent underline">Interactive API documentation (OpenAPI) <ExternalLink className="size-4" /></a>
    </Card>
  ),
};

export default function Docs() {
  const [tab, setTab] = useState<keyof typeof SECTIONS>("architecture");
  return (
    <>
      <PageHeader title="Technical Documentation" subtitle="Available offline. Full guides are in the docs folder of the project." icon={BookOpen} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} items={[{ value: "architecture", label: "Architecture" }, { value: "protocol", label: "Protocol" }, { value: "firmware", label: "Firmware" }, { value: "safety", label: "Safety" }, { value: "deployment", label: "Deployment" }]} /></div>
      {SECTIONS[tab]}
    </>
  );
}
