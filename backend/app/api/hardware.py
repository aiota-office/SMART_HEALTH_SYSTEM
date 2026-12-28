"""Physical hardware connection: serial ports, connection state, raw messages and reading history."""
import csv
import io
from datetime import timedelta

import serial
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import schemas
from ..acquisition import adapters, ports as port_info
from ..acquisition.flasher import flasher
from ..acquisition.readings import history
from ..acquisition.serial_service import serial_service
from ..core.db import get_db
from ..core.security import audit, current_user, require
from ..models import SensorReading, User, utcnow

router = APIRouter(prefix="/hardware")


@router.get("/adapters")
def list_adapters(user: User = Depends(current_user)):
    return [a.describe() for a in adapters.ADAPTERS.values()]


@router.get("/ports")
def ports(user: User = Depends(require("hardware.connect"))):
    return serial_service.ports()


@router.get("/status")
def status(user: User = Depends(current_user)):
    return serial_service.status()


@router.post("/connect")
def connect(data: schemas.SerialStart, user: User = Depends(require("hardware.connect")), db: Session = Depends(get_db)):
    if flasher.busy_port and flasher.busy_port.upper() == data.port.upper():
        raise HTTPException(409, f"Firmware is being uploaded to {data.port}; connect when the upload has finished.")
    try:
        result = serial_service.connect(data.port, data.baud)
    except (serial.SerialException, OSError, ValueError) as exc:
        raise HTTPException(400, port_info.open_error(data.port, exc)) from exc
    audit(db, user, "hardware.connected", f"{data.port}@{data.baud}")
    return result


@router.post("/disconnect")
def disconnect(user: User = Depends(require("hardware.connect")), db: Session = Depends(get_db)):
    result = serial_service.disconnect()
    audit(db, user, "hardware.disconnected", str(result.get("port")))
    return result


@router.post("/command")
def command(data: schemas.HardwareCommand, user: User = Depends(require("hardware.connect")), db: Session = Depends(get_db)):
    try:
        result = serial_service.send_command(data.command)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except serial.SerialTimeoutException as exc:
        raise HTTPException(504, "The board did not accept the command — is it powered on and in Bluetooth range?") from exc
    except (RuntimeError, serial.SerialException, OSError) as exc:
        raise HTTPException(409, str(exc)) from exc
    audit(db, user, "hardware.command", f"{data.command} -> {result.get('port')}")
    return result


@router.post("/wifi")
def wifi(data: schemas.WifiSetup, user: User = Depends(require("firmware.flash")), db: Session = Depends(get_db)):
    """Store, clear or query the connected board's Wi-Fi network (USB only; credentials are not logged)."""
    try:
        result = serial_service.wifi_setup(data.action, data.ssid, data.password, data.token)
    except serial.SerialTimeoutException as exc:
        raise HTTPException(504, "The board did not accept the Wi-Fi setup") from exc
    except (RuntimeError, serial.SerialException, OSError) as exc:
        raise HTTPException(409, str(exc)) from exc
    audit(db, user, "hardware.wifi", f"{data.action} -> {result.get('port')}")  # never the network name or password
    return result


@router.get("/raw")
def raw(limit: int = 100, user: User = Depends(current_user)):
    items = list(serial_service.raw)[-min(max(limit, 1), 300):]
    return list(reversed(items))


def _history(db: Session, sensor: str, minutes: float) -> list[SensorReading]:
    history.flush()
    since = utcnow() - timedelta(minutes=min(max(minutes, 0.1), 60 * 24 * 31))
    return list(db.scalars(select(SensorReading).where(SensorReading.sensor == sensor.upper(), SensorReading.received_at >= since)
                           .order_by(SensorReading.received_at)))


@router.get("/history")
def reading_history(sensor: str = "MLX90614", minutes: float = 60, max_points: int = 600,
                    user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = _history(db, sensor, minutes)
    step = max(1, len(rows) // max(10, min(max_points, 5000)))
    return {"sensor": sensor.upper(), "count": len(rows),
            "points": [{"t": r.received_at.isoformat() + "Z", "mode": r.mode, "device_uid": r.device_uid, **r.data} for r in rows[::step]]}


@router.get("/history.csv")
def reading_history_csv(sensor: str = "MLX90614", minutes: float = 60, user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = _history(db, sensor, minutes)
    adapter = adapters.find(sensor)
    keys = list(adapter.fields) if adapter and adapter.fields else sorted({k for r in rows for k in r.data})
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["# AIOTA Smart Health Lab — educational use only. Surface (skin) temperature, not core body temperature."])
    w.writerow(["received_at_utc", "mode", "device_uid", *keys])
    for r in rows:
        w.writerow([r.received_at.isoformat() + "Z", r.mode, r.device_uid, *[r.data.get(k, "") for k in keys]])
    return Response(out.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{sensor.lower()}-history.csv"'})
