# Installation and troubleshooting

| Symptom | Check |
|---|---|
| Header shows *Disconnected* | Backend running? `curl http://localhost:8000/api/v1/health`. The app reconnects automatically with back-off. |
| *No fresh data* in hardware mode | Device registered with the exact id in its frames? IoT Devices → messages rejected count. Device online? |
| Serial start fails | Port in use by the Arduino IDE/serial monitor; on Linux the user must be in `dialout`. |
| Garbled serial / checksum errors | Baud rate mismatch (firmware uses 115200). |
| MQTT *not connected* | `AIOTA_MQTT_HOST/USERNAME/PASSWORD`; `mosquitto_sub -u aiota-backend -P ... -t 'aiota/#' -v`. |
| ESP32 publishes nothing | `secrets.h`, Wi-Fi coverage, Mosquitto account for the device, ACL username = device id. |
| Values show *Unavailable* | No valid reading from any source — this is intentional, values are never shown as zero. |
| Physical units missing | No *validated* calibration profile; the app shows volts until one exists. |
| Setup page refuses | Create the administrator with `python -m app.cli create-admin`. |
| 3D anatomy slow | Settings → 3D quality Low, Low-power mode on. |
| PWA cannot be installed | Needs HTTPS or localhost; the site still works over plain HTTP on the LAN. |
| Kiosk shows an error page at boot | It retries for 3 minutes; check `systemctl status aiota-backend`. |
| Report says SIMULATED | The session was recorded in simulation (or contained data from a simulated device). |

Logs: `journalctl -u aiota-backend -f` (native) or `docker compose logs -f backend`.
