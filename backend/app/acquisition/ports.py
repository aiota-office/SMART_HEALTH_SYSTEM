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


def lookup(port: str) -> dict | None:
    """Describe one port by name, or None if the system does not list it."""
    from serial.tools import list_ports

    for p in list_ports.comports():
        if p.device.upper() == port.upper():
            return describe(p)
    return None


def unreachable(exc: BaseException) -> bool:
    """Windows reports a Bluetooth board that does not answer as a 'semaphore timeout' (error 121)."""
    return "semaphore timeout" in str(exc).lower()


BOARD_WIFI_PORT = 3333
APP_PORTS = {5173: "the app's web page", 8000: "the app's server", 1883: "the MQTT broker"}


def own_addresses() -> set[str]:
    """This computer's non-loopback IPv4 addresses."""
    import socket

    try:
        found = set(socket.gethostbyname_ex(socket.gethostname())[2])
    except OSError:
        found = set()
    return {a for a in found if not a.startswith("127.")}


def check_wifi_target(host: str, port: int) -> None:
    """Catch the usual mix-up of typing this computer's address or the app's port instead of the board's."""
    if port in APP_PORTS:
        raise ValueError(f"Port {port} is {APP_PORTS[port]}, not a board. Boards on Wi-Fi listen on port {BOARD_WIFI_PORT}.")
    if host in own_addresses():
        raise ValueError(f"{host} is this computer's own address. Enter the board's IP address instead: the board "
                         "prints it over USB when it joins Wi-Fi (the Wi-Fi tab then offers \"Use it\").")


def open_error(port: str, exc: BaseException) -> str:
    """Explain an open failure in terms of the link the user picked."""
    if port.lower().startswith("tcp://") and isinstance(exc, ValueError):
        return str(exc)
    if port.lower().startswith("tcp://"):
        return (f"Could not reach the board at {port[6:]} over Wi-Fi: {exc}. Check that the board and this computer are on the "
                "same network and that the address matches the one the board printed over USB.")
    info = lookup(port)
    kind = info["kind"] if info else None
    if kind == "bluetooth-incoming":
        return (f"{port} is a Bluetooth incoming port, which the boards never use. Choose the board's outgoing port instead.")
    if kind == "bluetooth-outgoing" or (kind is None and unreachable(exc)):
        name = (info or {}).get("board_name") or "the board"
        return (f"{port} (Bluetooth → {name}) did not answer. Check that {name} is switched on and within a few metres, and that "
                "no phone, plot script or other program is connected to it. If it was connected before, press the board's "
                "EN/RESET button, wait 3 seconds and try again.")
    if info is None:
        return f"Could not open {port}: the port is not present. Plug the board in, then press refresh."
    return f"Could not open {port}: {exc}. Close the Arduino IDE Serial Monitor or any plot script and check the cable."
