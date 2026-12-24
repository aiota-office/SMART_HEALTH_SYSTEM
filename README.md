# AIOTA Smart Health Lab

**Explore. Measure. Analyze. Innovate.**

An offline-first biomedical engineering training platform: physical sensors on ATmega2560 nodes and ESP32
gateways, a Raspberry Pi 4 server, and a touch-friendly web app with live waveforms, 14 guided experiments,
interactive 3D anatomy, signal analytics, fault simulation, assessments and reports.

> **Educational and experimental use only.** This is not a medical device. It must not be used for diagnosis,
> treatment or patient monitoring. See [docs/safety](docs/safety/README.md).

Everything works without hardware: a deterministic simulator produces clearly labelled signals. Hardware data
is accepted only from registered devices, and simulated data is never presented as a measurement.

## Quick start (Windows, development)

Requirements: Python 3.13, Node.js 22.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\dev.ps1
```

This creates `.venv`, installs packages, creates `.env` with **demo mode on**, starts the API on
http://127.0.0.1:8000 and the app on http://localhost:5173.

Demo accounts (created only in demo mode, on an empty database): `admin`, `faculty`, `student`, `demo`
(read-only). Their password is `AIOTA_DEMO_PASSWORD` in `.env` (default `aiota-demo-2026`). Never enable demo
mode in a real deployment.

Without demo mode, create the first administrator from the server:

```powershell
cd backend; ..\.venv\Scripts\python -m app.cli create-admin admin "Lab Administrator"
```

## Physical sensor: MLX90614 over USB (Windows)

Start the backend and the frontend in two PowerShell windows:

```powershell
cd D:\smart_health; .\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

```powershell
cd D:\smart_health\frontend; npm run dev
```

Open http://localhost:5173/lab/temperature, switch to **Hardware**, choose the Arduino's COM port at 115200 and
press **Connect**. Close the Arduino IDE Serial Monitor first. Details, the Docker serial bridge and accepted message
formats are in [docs/hardware/mlx90614-usb.md](docs/hardware/mlx90614-usb.md).

## ESP32 biosignal boards (ECG, EMG, GSR, BioAmp EXG)

With the same two servers running, open http://localhost:5173/lab/biosignals, switch to **Hardware**, connect the
board's outgoing Bluetooth COM port (or USB) at 115200, then press **Start**. For the BioAmp, choose ECG, EEG, EMG
or EOG first. Never attach electrodes while a USB cable is connected. See
[docs/hardware/esp32-boards.md](docs/hardware/esp32-boards.md).

## Tests

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\test.ps1
```

Backend: pytest (API, roles, WebSocket streaming, recording, reports, protocol parsing, DSP against synthetic
reference signals). Frontend: TypeScript strict check and Vitest. Firmware: `pio run -d <project>`.
Current results are in [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Deployment

- Raspberry Pi 4 (native, recommended): `sudo ./scripts/raspberry-pi/setup.sh`
- Docker (PC or Pi): `docker compose up -d --build` (Pi: add `-f docker-compose.pi.yml`)
- Details, kiosk mode, backups and secure remote access: [docs/deployment](docs/deployment/README.md)

## Repository layout

| Path | Contents |
|---|---|
| `backend/` | FastAPI app, SQLAlchemy models, Alembic migrations, DSP, simulator, MQTT/serial acquisition, reports, assistant, tests |
| `frontend/` | React + TypeScript (strict) + Vite + Tailwind, uPlot/ECharts charts, React Three Fiber anatomy |
| `firmware/` | PlatformIO projects: ATmega2560 node, ESP32 gateway, 10 sensor examples, shared serial protocol |
| `infrastructure/` | Dockerfile, Nginx, Mosquitto (authenticated + ACL), systemd units |
| `scripts/` | Windows dev/test, Raspberry Pi setup and kiosk, backup/restore, benchmark, simulated MQTT device |
| `docs/` | Architecture, hardware and wiring, deployment, safety, API (OpenAPI), user guides, asset licences |

## Key limitations

The procured hardware does not meet several client specifications (24-bit ECG ADC, 22-bit SpO₂ ADC, electrode
respiration, NIBP, bio-impedance). These are tracked honestly in the in-app compliance tracker and
[docs/hardware](docs/hardware/README.md). Only the MLX90614 has been tested with physical hardware so far.
