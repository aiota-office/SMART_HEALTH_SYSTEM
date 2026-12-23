"""Device registry, sensors, serial/MQTT control, dashboard and system resources."""
import json
import os
import shutil
import time
from pathlib import Path

import serial
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import schemas
from ..acquisition.ingest import ONLINE_WINDOW, ingestor
from ..acquisition.serial_service import serial_service
from ..core.config import get_settings
from ..core.db import get_db
from ..core.security import audit, current_user, require
from ..models import AuditLog, Device, DeviceEvent, ExperimentSession, Sensor, User, utcnow
from ..mqtt.client import mqtt_service
from ..services import progress
from ..services.recorder import storage_bytes

router = APIRouter()
STARTED = time.time()


def device_out(d: Device) -> dict:
    keys = ("id", "device_uid", "name", "group_name", "controller", "connection", "capabilities",
            "firmware_version", "hardware_revision", "ip_address", "rssi", "battery", "uptime_s",
            "packets_received", "packets_lost", "config")
    online = bool(d.last_heartbeat and utcnow() - d.last_heartbeat < ONLINE_WINDOW)
    return {**{k: getattr(d, k) for k in keys}, "online": online,
            "last_heartbeat": d.last_heartbeat.isoformat() + "Z" if d.last_heartbeat else None,
            "mqtt_topic": f"aiota/healthlab/v1/devices/{d.device_uid}/#"}


@router.get("/devices")
def devices(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [device_out(d) for d in db.scalars(select(Device).order_by(Device.device_uid))]


@router.post("/devices", status_code=201)
def add_device(data: schemas.DeviceIn, user: User = Depends(require("devices.manage")), db: Session = Depends(get_db)):
    if db.scalar(select(Device.id).where(Device.device_uid == data.device_uid)):
        raise HTTPException(409, "A device with that ID already exists")
    device = Device(**data.model_dump())
    db.add(device)
    db.commit()
    audit(db, user, "device.registered", device.device_uid)
    return device_out(device)


def _device(db: Session, device_id: int) -> Device:
    device = db.get(Device, device_id)
    if not device:
        raise HTTPException(404, "Device not found")
    return device


@router.put("/devices/{device_id}")
def update_device(device_id: int, data: schemas.DeviceIn, user: User = Depends(require("devices.manage")),
                  db: Session = Depends(get_db)):
    device = _device(db, device_id)
    if data.device_uid != device.device_uid:
        raise HTTPException(422, "The device ID cannot be changed")
    for key, value in data.model_dump().items():
        setattr(device, key, value)
    db.commit()
    published = mqtt_service.publish_config(device.device_uid, json.dumps(device.config))
    audit(db, user, "device.updated", device.device_uid)
    return {**device_out(device), "config_published": published}


@router.delete("/devices/{device_id}", status_code=204)
def remove_device(device_id: int, user: User = Depends(require("devices.manage")), db: Session = Depends(get_db)):
    device = _device(db, device_id)
    uid = device.device_uid
    db.delete(device)
    db.commit()
    audit(db, user, "device.removed", uid)


@router.get("/devices/{device_id}/events")
def events(device_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    uid = _device(db, device_id).device_uid
    rows = db.scalars(select(DeviceEvent).where(DeviceEvent.device_uid == uid)
                      .order_by(DeviceEvent.id.desc()).limit(100))
    return [{"level": e.level, "message": e.message, "at": e.created_at.isoformat() + "Z"} for e in rows]


@router.get("/sensors")
def sensors(user: User = Depends(current_user), db: Session = Depends(get_db)):
    links = {d.id: d for d in db.scalars(select(Device))}
    out = []
    for s in db.scalars(select(Sensor).order_by(Sensor.id)):
        d = links.get(s.device_id)
        out.append({"id": s.id, "sensor_uid": s.sensor_uid, "name": s.name, "sku": s.sku, "type": s.sensor_type,
                    "quantity": s.quantity, "device_id": s.device_id,
                    "status": "connected" if d and device_out(d)["online"] else "not_connected"})
    return out


@router.put("/sensors/{sensor_id}/device/{device_id}")
def map_sensor(sensor_id: int, device_id: int, user: User = Depends(require("devices.manage")),
               db: Session = Depends(get_db)):
    """device_id 0 removes the mapping. Mapping is free-form: no fixed controller assignments."""
    sensor = db.get(Sensor, sensor_id)
    if not sensor:
        raise HTTPException(404, "Sensor not found")
    sensor.device_id = _device(db, device_id).id if device_id else None
    db.commit()
    return {"ok": True}


@router.get("/system/acquisition")
def acquisition(user: User = Depends(current_user)):
    return {"serial": serial_service.legacy_state, "mqtt": {"configured": bool(get_settings().mqtt_host),
            "connected": mqtt_service.connected}, "accepted": ingestor.accepted, "rejected": ingestor.rejected}


@router.get("/system/serial/ports")
def ports(user: User = Depends(require("devices.manage"))):
    return serial_service.ports()


@router.post("/system/serial/start")
def serial_start(data: schemas.SerialStart, user: User = Depends(require("devices.manage")),
                 db: Session = Depends(get_db)):
    try:
        serial_service.connect(data.port, data.baud)
    except (serial.SerialException, OSError, ValueError) as exc:
        raise HTTPException(400, f"Could not open {data.port}: {exc}") from exc
    audit(db, user, "serial.started", f"{data.port}@{data.baud}")
    return serial_service.legacy_state


@router.post("/system/serial/stop")
def serial_stop(user: User = Depends(require("devices.manage"))):
    serial_service.disconnect()
    return serial_service.legacy_state


def _read(path: str) -> str | None:
    try:
        return Path(path).read_text()
    except OSError:
        return None


@router.get("/system/health")
def health(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """CPU temperature and memory come from Linux files; elsewhere they are reported unavailable."""
    disk = shutil.disk_usage(get_settings().data_dir)
    temp = _read("/sys/class/thermal/thermal_zone0/temp")
    meminfo = _read("/proc/meminfo")
    memory = None
    if meminfo:
        kb = {line.split(":")[0]: int(line.split()[1]) for line in meminfo.splitlines() if ":" in line}
        memory = {"total_mb": kb["MemTotal"] // 1024, "available_mb": kb["MemAvailable"] // 1024}
    load = os.getloadavg()[0] if hasattr(os, "getloadavg") else None
    return {"uptime_s": int(time.time() - STARTED), "cpu_load_1m": load, "cpu_count": os.cpu_count(),
            "cpu_temperature_c": int(temp) / 1000 if temp else None, "memory": memory,
            "disk": {"total_gb": round(disk.total / 1e9, 1), "free_gb": round(disk.free / 1e9, 1)},
            "server_time": utcnow().isoformat() + "Z"}


@router.get("/dashboard")
def dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    all_devices = [device_out(d) for d in db.scalars(select(Device))]
    recent = db.scalars(select(ExperimentSession).where(ExperimentSession.user_id == user.id)
                        .order_by(ExperimentSession.id.desc()).limit(5))
    xp = progress.total_xp(db, user.id)
    return {"devices_total": len(all_devices), "devices_online": sum(d["online"] for d in all_devices),
            "recent": [{"id": r.id, "name": r.name, "experiment_code": r.experiment_code, "mode": r.mode,
                        "duration_s": r.duration_s} for r in recent],
            "session_count": db.scalar(select(func.count(ExperimentSession.id))
                                       .where(ExperimentSession.user_id == user.id)),
            "xp": xp, "level": progress.level_for(xp), "storage_bytes": storage_bytes(db)}


@router.get("/system/audit")
def audit_log(user: User = Depends(require("audit.read")), db: Session = Depends(get_db), limit: int = 100):
    query = (select(AuditLog, User.username).join(User, User.id == AuditLog.user_id, isouter=True)
             .order_by(AuditLog.id.desc()).limit(min(max(limit, 1), 500)))
    if user.role.name != "system_admin":
        query = query.where(User.institution_id == user.institution_id)
    return [{"at": a.created_at.isoformat() + "Z", "user": name, "action": a.action, "detail": a.detail}
            for a, name in db.execute(query)]
