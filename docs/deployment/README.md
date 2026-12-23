# Deployment

## 1. Windows development

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\dev.ps1
```

API http://127.0.0.1:8000 (OpenAPI at `/api/docs`), app http://localhost:5173. Data is stored in `data/`.
To serve the built app from the backend alone: `cd frontend; npm run build`, then open http://127.0.0.1:8000.

Simulated wireless device (needs a broker and `AIOTA_MQTT_HOST` in `.env`):

```powershell
.\.venv\Scripts\python scripts\simulated_mqtt_device.py --host 127.0.0.1 --device node-001
```

## 2. Docker (Windows Docker Desktop, Linux, Raspberry Pi)

```bash
cp .env.example .env            # edit it
docker run --rm -v "$PWD/infrastructure/mosquitto:/m" eclipse-mosquitto:2.0 \
  mosquitto_passwd -b -c /m/passwd aiota-backend '<same as AIOTA_MQTT_PASSWORD>'
docker compose up -d --build                                     # PC: http://localhost:8080
docker compose -f docker-compose.yml -f docker-compose.pi.yml up -d --build   # Pi: http://<pi-ip>
docker compose exec -w /app/backend backend python -m app.cli create-admin admin "Lab Admin"
```

Data lives in the `aiota-data` volume (Pi: `/var/lib/aiota`).

## 3. Raspberry Pi 4 native install (recommended for the lab)

Raspberry Pi OS 64-bit (Bookworm), with the touchscreen configured (`scripts/raspberry-pi/touchscreen.md`).

```bash
git clone <repo> aiota && cd aiota
sudo ./scripts/raspberry-pi/setup.sh
```

The script installs Python, Node, Mosquitto (authenticated, ACL per device), Nginx, the backend as a hardened
systemd service, a nightly backup timer and a Chromium kiosk user service. It then prints the command that
creates the first administrator.

Add a device account (username = device id): `sudo mosquitto_passwd -b /etc/mosquitto/passwd node-001 '<pw>'`
and `sudo systemctl restart mosquitto`.

### Kiosk

`aiota-kiosk.service` waits for `/api/v1/health`, then opens Chromium with `--kiosk`. It restarts automatically.
To leave kiosk mode: attach a keyboard and press Alt+F4 (it restarts in 5 s), or over SSH:
`systemctl --user stop aiota-kiosk`.

### Network

The Pi needs no internet. Give it a fixed address (DHCP reservation or NetworkManager) so ESP32 gateways can
find the broker. Never forward ports 1883 or 8000 to the internet.

## 4. Backup and restore

```bash
sudo -u aiota /opt/aiota/scripts/backup/backup.sh /var/lib/aiota /var/backups/aiota     # nightly via timer
sudo /opt/aiota/scripts/backup/restore.sh /var/backups/aiota/aiota-<stamp>.db.gz
```

The backup uses SQLite's online backup API, so it is consistent while the server runs. Copy backups off the Pi.

## 5. Remote access and HTTPS

Do not expose the Pi directly. Use a VPN (WireGuard/Tailscale) into the lab network, or an institutional reverse
proxy with HTTPS. For HTTPS on the LAN (needed to install the PWA from other devices), add a certificate to the
Nginx config (see the commented `listen 443` lines).

## 6. Institutional server (optional)

The same Docker Compose setup runs on any Linux server. Use PostgreSQL via `AIOTA_DATABASE_URL`, put it behind the
institution's HTTPS proxy, and keep MQTT on the lab network. A server is never required for the lab to work.
