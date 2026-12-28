"""Build the ESP32 board sketches into ready-to-upload images for the website's Firmware page.

    python scripts/build_firmware.py --pio <path to pio>     (all boards)
    python scripts/build_firmware.py --only SH-GSR-001       (one image)

Each sketch folder in firmware/esp32_boards is compiled with PlatformIO into a temporary project under
firmware/.build (git-ignored). esptool merges bootloader + partition table + app into one image, flashed at 0x0, in
firmware/images/<image>.bin, and firmware/images/manifest.json lists every image with its SHA-256.

The website flashes these images with esptool, so the Raspberry Pi or lab PC needs no compiler. Images contain
no Wi-Fi credentials: those are set on each board over USB after flashing (see aiota_wifi.h).

Pinned toolchain: PlatformIO Core 6.2.0 and the pioarduino ESP32 platform 55.03.35 (Arduino-ESP32 core 3.3.5, the
core the kit's sketches were written for; core 4.0 dropped the BLEDevice.h API the radar sketch uses).
The build stops if that platform release is not the one installed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKETCHES = ROOT / "firmware" / "esp32_boards"
BUILD = ROOT / "firmware" / ".build"
IMAGES = ROOT / "firmware" / "images"

PLATFORM_URI = "https://github.com/pioarduino/platform-espressif32/releases/download/55.03.35/platform-espressif32.zip"
PLATFORM_VERSION = "55.3.35"
ARDUINO_CORE = "3.3.5"
# The second-stage bootloader sits at 0x1000 on the original ESP32 and at 0x0 on the ESP32-C6.
ESP32 = {"board": "esp32dev", "chip": "esp32", "bootloader_offset": "0x1000", "flags": []}
XIAO_C6 = {"board": "seeed_xiao_esp32c6", "chip": "esp32c6", "bootloader_offset": "0x0",
           "flags": ["-DARDUINO_USB_CDC_ON_BOOT=1", "-DARDUINO_USB_MODE=1"]}

# image id, sketch folder, device id, target, extra flags, what it is
BOARDS = [
    ("SH-TEMP-001", "SH_MLX90614", "SH-TEMP-001", ESP32, [], "MLX90614 infrared thermometer (I2C SDA 21, SCL 22)"),
    ("SH-OXI-001", "SEN0518", "SH-OXI-001", ESP32, [], "DFRobot SEN0518 heart rate and SpO2 module (I2C SDA 21, SCL 22)"),
    ("SH-GSR-001", "GSR_GPIO34_BT", "SH-GSR-001", ESP32, [], "Grove GSR, signal on GPIO34"),
    ("SH-EMG-001", "Grove_EMG_V41", "SH-EMG-001", ESP32, [], "Grove EMG detector v4.1, signal on GPIO34"),
    ("SH-ECG-001", "SH_ECG_ESP32_V2", "SH-ECG-001", ESP32, [], "DFRobot SEN0213 ECG, GPIO34 via 2.2 kOhm / 10 kOhm divider"),
    ("SH-EXG-001", "BioAmp_GPIO34", "SH-EXG-001", ESP32, [], "BioAmp EXG Pill, GPIO34 via 2 kOhm / 1 kOhm divider"),
    ("SH-EXG-002", "BioAmp_GPIO34", "SH-EXG-002", ESP32, ['-DEXG_DEVICE_ID=\\"SH-EXG-002\\"'], "Second BioAmp EXG Pill (separate board)"),
    ("SH-RESP-001", "MR60BHA2_Standalone", "SH-RESP-001", XIAO_C6, [], "Seeed XIAO ESP32-C6 + MR60BHA2 60 GHz radar kit"),
]


def run(cmd: list[str], env: dict) -> None:
    print("  $", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True, env=env)


def platform_version(core_dir: Path | None) -> str | None:
    """Version of the installed platform that was installed from PLATFORM_URI (None if it is not installed yet)."""
    base = core_dir or Path.home() / ".platformio"
    for meta in (base / "platforms").glob("espressif32*/.piopm"):
        try:
            info = json.loads(meta.read_text())
        except (OSError, ValueError):
            continue
        if info.get("spec", {}).get("uri") == PLATFORM_URI:
            return info.get("version")
    return None


def git_revision() -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def build(image: str, folder: str, device_id: str, target: dict, flags: list[str], pio: str, env: dict) -> dict:
    src = SKETCHES / folder
    master = (SKETCHES / "common" / "aiota_wifi.h").read_bytes()
    if (src / "aiota_wifi.h").read_bytes() != master:
        raise SystemExit(f"{folder}/aiota_wifi.h differs from common/aiota_wifi.h; copy the master file into the sketch folder")
    project = BUILD / image
    shutil.rmtree(project, ignore_errors=True)
    (project / "src").mkdir(parents=True)
    for f in src.iterdir():
        if f.suffix in {".ino", ".h", ".cpp"} and f.name != "wifi_secrets.h":  # never bake local credentials in
            shutil.copy2(f, project / "src" / f.name)
    build_flags = "\n    ".join(target["flags"] + flags) or ""
    (project / "platformio.ini").write_text(
        # A shared object cache: the Arduino core is compiled once, not once per image.
        f"[platformio]\nbuild_cache_dir = {(BUILD / 'cache').as_posix()}\n\n"
        f"[env:{target['board']}]\nplatform = {PLATFORM_URI}\nboard = {target['board']}\nframework = arduino\n"
        f"board_build.partitions = huge_app.csv\nbuild_flags =\n    {build_flags}\n",
        encoding="utf-8",
    )
    run([pio, "run", "-d", str(project)], env)
    out = project / ".pio" / "build" / target["board"]
    parts = [out / "bootloader.bin", out / "partitions.bin", out / "firmware.bin"]
    missing = [p.name for p in parts if not p.exists()]
    if missing:
        raise SystemExit(f"{image}: PlatformIO did not produce {', '.join(missing)} in {out}")
    IMAGES.mkdir(parents=True, exist_ok=True)
    dest = IMAGES / f"{image}.bin"
    # One image flashed at 0x0. Gaps (including otadata at 0xe000) are filled with 0xFF, so the bootloader
    # starts app0, the only app partition in huge_app.csv.
    run([sys.executable, "-m", "esptool", "--chip", target["chip"], "merge-bin", "-o", str(dest),
         target["bootloader_offset"], str(parts[0]), "0x8000", str(parts[1]), "0x10000", str(parts[2])], env)
    data = dest.read_bytes()
    return {
        "id": image, "device_id": device_id, "sketch": folder, "chip": target["chip"], "board": target["board"],
        "description": dict((b[0], b[5]) for b in BOARDS)[image], "file": dest.name, "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(), "flash_offset": 0, "partitions": "huge_app",
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--pio", default=shutil.which("pio") or "pio", help="path to the PlatformIO executable")
    ap.add_argument("--only", action="append", help="build only this image id (repeatable)")
    args = ap.parse_args()

    env = os.environ.copy()
    core = Path(env["PLATFORMIO_CORE_DIR"]) if env.get("PLATFORMIO_CORE_DIR") else None
    installed = platform_version(core)
    if installed not in (None, PLATFORM_VERSION):
        raise SystemExit(f"ESP32 platform {installed} is installed; these images are pinned to {PLATFORM_VERSION}.")

    manifest_path = IMAGES / "manifest.json"
    previous = json.loads(manifest_path.read_text()) if manifest_path.exists() else {"images": []}
    # Images from another toolchain are dropped: one manifest, one core.
    same = previous.get("toolchain", {}).get("arduino_esp32") == ARDUINO_CORE
    images = {i["id"]: i for i in previous.get("images", [])} if same else {}
    order = [b[0] for b in BOARDS]

    def save() -> None:
        manifest = {
            "schema_version": 1,
            "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "source_revision": git_revision(),
            "toolchain": {"platformio_platform": f"pioarduino espressif32 {platform_version(core) or PLATFORM_VERSION}", "arduino_esp32": ARDUINO_CORE},
            "images": sorted(images.values(), key=lambda i: order.index(i["id"]) if i["id"] in order else 99),
        }
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote {manifest_path} ({len(manifest['images'])} images)", flush=True)

    failed = []
    for image, folder, device_id, target, flags, _ in BOARDS:
        if args.only and image not in args.only:
            continue
        print(f"== {image} ({folder}, {target['board']})", flush=True)
        # PlatformIO's tool set-up can time out on a slow network; one retry, then move on to the next board.
        for attempt in (1, 2):
            try:
                images[image] = build(image, folder, device_id, target, flags, args.pio, env)
                break
            except subprocess.CalledProcessError as exc:
                print(f"!! {image}: build failed (attempt {attempt}): {exc}", flush=True)
        else:
            failed.append(image)
            continue
        save()
    if failed:
        raise SystemExit(f"Failed: {', '.join(failed)}")


if __name__ == "__main__":
    sys.exit(main())
