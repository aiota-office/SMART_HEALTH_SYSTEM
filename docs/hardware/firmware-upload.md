# Firmware upload from the website

**Status (2026-12-28):** upload service, Firmware page and Wi-Fi setup tested in software with a stand-in for esptool
(`backend/tests/test_firmware.py`). Images built for all board types. Uploading to physical boards: see
PROJECT_STATUS.md for what has been tried on real hardware.

## Who and how

**Firmware Upload** (`/firmware`, admin and faculty only: permission `firmware.flash`):

1. Plug the new ESP32 board in with a USB cable. Close the Arduino IDE Serial Monitor and plot scripts.
2. Choose the board's sensor (for example **SH-GSR-001**) and its USB port, then **Upload**. It takes about 30–60 s.
3. When it finishes, press **Connect** and open the board's lab page.
4. Optional: in **Wi-Fi setup**, enter the lab network and press **Save to board**.

If an upload cannot connect, hold the board's **BOOT** button while the upload starts. The radar kit
(XIAO ESP32-C6) enumerates as its own USB port.

## What the server allows

- **Only bundled images.** The website can write only the images listed in `firmware/images/manifest.json`, and only
  when the file's SHA-256 matches. It never compiles or accepts uploaded code.
- **USB only.** The port must be a USB serial port. Bluetooth and Wi-Fi links cannot reprogram a board, and the server
  refuses them.
- **One upload at a time.** The serial link on that port is closed first, and connecting to it is refused while an
  upload runs.
- **esptool** (pinned in `backend/requirements.txt`) writes the merged image at `0x0` at 460800 baud and verifies it.
  It runs as a child process with a 240 s limit.
- **Audit.** Every upload and every Wi-Fi setup is written to the audit log. The Wi-Fi network name and password are
  never logged or stored.

## Wi-Fi setup

The board stores the network in its NVS. The server sends it over USB as short commands that fit every sketch's
31-character command buffer:

```
WIFI:BEGIN
WIFI:S:4C6162204E6574          (network name, hex, up to 11 bytes per line)
WIFI:P:****                     (password, hex; shown masked in the raw log)
WIFI:SAVE
```

`WIFI:STATUS` reports `{"type":"wifi_status",...}` and `WIFI:CLEAR` forgets the network. WIFI commands are refused over
the Wi-Fi link itself. When the board joins the network it announces `{"type":"wifi","ip":...,"port":3333}`; use that
address on the Wi-Fi tab of the connection card.

## Building the images

The Raspberry Pi or lab PC needs no compiler: the images are committed in `firmware/images/`. To rebuild after
changing a sketch (Windows: run from PowerShell, not Git Bash):

```powershell
pip install platformio==6.2.0
python scripts/build_firmware.py
```

Pinned toolchain: PlatformIO Core 6.2.0 with the pioarduino ESP32 platform 55.03.35 (Arduino-ESP32 core 3.3.5, the
core the kit was written for; core 4.0 removed the BLE API the radar sketch uses). The script
refuses a different platform version. All images use the Huge APP partition table (Wi-Fi and Bluetooth together do not
fit the default one). `--only SH-GSR-001` rebuilds a single image.
