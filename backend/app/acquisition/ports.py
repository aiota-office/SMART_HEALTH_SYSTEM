"""Describe serial ports so users can pick the right one.

Windows creates two COM ports for every paired Bluetooth SPP device:
  * outgoing: the PC connects to the board. Its hardware ID contains the board's Bluetooth address.
    This is the one the app (and the bench plot scripts) use.
  * incoming: the PC waits for the board to connect. Its address is all zeros. The ESP32 firmware
    never calls the PC, so this port is not used.
Board names come from the Windows Bluetooth pairing list.
"""
import re
import sys
import time

USB_SERIAL_CHIPS = {0x10C4: "Silicon Labs CP210x", 0x1A86: "WCH CH340", 0x0403: "FTDI", 0x2341: "Arduino", 0x2A03: "Arduino"}
_BT_ADDRESS = re.compile(r"&([0-9A-F]{12})_", re.I)
_cache: dict = {"at": 0.0, "names": {}}


def bluetooth_names() -> dict[str, str]:
    """Paired device names by 12-hex-digit address (Windows only; empty elsewhere)."""
    if sys.platform != "win32":
        return {}
    if time.monotonic() - _cache["at"] < 30:
        return _cache["names"]
    names: dict[str, str] = {}
    try:
        import winreg

        root = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Services\BTHPORT\Parameters\Devices")
        i = 0
        while True:
            try:
                addr = winreg.EnumKey(root, i)
            except OSError:
                break
            i += 1
            try:
                value, _ = winreg.QueryValueEx(winreg.OpenKey(root, addr), "Name")
                name = value.rstrip(b"\x00").decode("utf-8", "replace") if isinstance(value, bytes) else str(value)
                names[addr.lower()] = name
            except OSError:
                continue
    except OSError:
        pass
    _cache.update(at=time.monotonic(), names=names)
    return names


def describe(p) -> dict:
    """Classify one pyserial ListPortInfo."""
    description = p.description or ""
    hwid = p.hwid or ""
    info = {"port": p.device, "description": description, "manufacturer": p.manufacturer or "", "vid": p.vid, "pid": p.pid,
            "kind": "other", "bt_address": None, "board_name": None, "recommended": False}
    if p.vid is not None:
        chip = USB_SERIAL_CHIPS.get(p.vid)
        info.update(kind="usb", recommended=chip is not None)
        info["label"] = f"{p.device} — USB ({chip or description})"
    elif "BTHENUM" in hwid.upper() or "bluetooth" in description.lower():
        m = _BT_ADDRESS.search(hwid)
        addr = m.group(1).lower() if m else ""
        if addr and addr != "000000000000":
            name = bluetooth_names().get(addr)
            info.update(kind="bluetooth-outgoing", bt_address=addr, board_name=name, recommended=True)
            info["label"] = f"{p.device} — Bluetooth outgoing → {name or addr.upper()}"
        else:
            info.update(kind="bluetooth-incoming")
            info["label"] = f"{p.device} — Bluetooth incoming (not used by the boards)"
    else:
        info["label"] = f"{p.device} — {description}"
    info["likely_arduino"] = info["recommended"]
    return info


ORDER = {"usb": 0, "bluetooth-outgoing": 1, "other": 2, "bluetooth-incoming": 3, "mock": 4}
