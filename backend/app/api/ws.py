"""Live data WebSocket. The first message must authenticate; tokens are never put in the URL."""
import asyncio
import json
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..acquisition.hub import hub
from ..acquisition.serial_service import serial_service
from ..content.faults import FAULTS
from ..core.db import SessionLocal
from ..core.security import has_permission, user_from_token
from ..models import FaultScenario
from ..services.recorder import Recorder
from ..services.stream import TICK, SimStream
from ..simulation.generators import CHANNELS

router = APIRouter()
# Channels that only hardware produces (no simulator equivalent).
HARDWARE_CHANNELS = {"EMG_RMS"}


@router.websocket("/ws/live")
async def live(ws: WebSocket):
    await ws.accept()
    try:
        first = await asyncio.wait_for(ws.receive_json(), timeout=5)
        with SessionLocal() as db:
            user = user_from_token(db, str(first.get("token", ""))) if first.get("action") == "auth" else None
            can_record = bool(user) and has_permission(user, "sessions.record")
    except (asyncio.TimeoutError, ValueError, KeyError, AttributeError):
        user = None
    except WebSocketDisconnect:
        return
    if user is None:
        await ws.close(code=4401)
        return

    # Sensors first: nothing simulated is streamed unless the user opens a simulation page.
    state = {"mode": "hardware", "paused": False, "recorder": None}
    stream = SimStream()
    queue = hub.subscribe()
    send_lock = asyncio.Lock()

    async def send(message: dict):
        async with send_lock:
            await ws.send_text(json.dumps(message, separators=(",", ":")))

    async def recording_status():
        r = state["recorder"]
        await send({"type": "recording", "active": r is not None, "paused": bool(r and r.paused),
                    "session_id": r.session_id if r else None})

    async def stop_recording():
        r = state["recorder"]
        if r:
            state["recorder"] = None
            sid = await asyncio.to_thread(r.stop)
            return sid

    async def deliver(message: dict):
        r = state["recorder"]
        if r and message["type"] in ("waveform", "scalars"):
            await asyncio.to_thread(r.add, message)
            if r.over_limit:
                await stop_recording()
                await send({"type": "notice", "message": "Recording stopped at the configured time limit"})
                await recording_status()
        if not state["paused"]:
            await send(message)

    async def produce_simulation():
        next_at = time.monotonic()
        while True:
            next_at += TICK
            await asyncio.sleep(max(0, next_at - time.monotonic()))
            if time.monotonic() - next_at > 1:
                next_at = time.monotonic()
            if state["mode"] == "simulation":
                for m in stream.tick():
                    await deliver(m)

    async def produce_hardware():
        while True:
            m = await queue.get()
            if m["type"] == "hardware_status":
                await send(m)  # connection state is shown in every mode
            elif state["mode"] == "hardware" and (m["type"] != "waveform" or m["channel"] in stream.channels):
                await deliver(m)

    async def consume():
        while True:
            msg = await ws.receive_json()
            if not isinstance(msg, dict):
                continue
            action = msg.get("action")
            if action == "subscribe":
                stream.channels = [c for c in msg.get("channels", []) if c in CHANNELS or c in HARDWARE_CHANNELS][:6]
            elif action == "mode" and msg.get("mode") in ("simulation", "hardware"):
                await stop_recording()  # a recording never mixes real and simulated data
                state["mode"] = msg["mode"]
                await send({"type": "mode", "mode": state["mode"]})
                await recording_status()
            elif action == "params" and isinstance(msg.get("params"), dict):
                try:
                    stream.configure(msg["params"])
                except (TypeError, ValueError):
                    await send({"type": "error", "message": "Invalid simulation parameter"})
                await send({"type": "params", "params": stream.params.as_dict()})
            elif action == "restart":
                stream.restart()
            elif action == "fault":
                entry = FAULTS.get(msg.get("code"))
                stream.fault = dict(entry[1]) if entry else {}
                stream.frozen.clear()
                await send({"type": "fault", "code": msg.get("code") if entry else None,
                            "log": entry[2] if entry else None})
            elif action == "challenge":
                with SessionLocal() as db:
                    row = db.get(FaultScenario, int(msg.get("id", 0)))
                    entry = FAULTS.get(row.fault_code) if row and row.user_id == user.id else None
                if entry:
                    state["mode"] = "simulation"
                    stream.fault = dict(entry[1])
                    stream.frozen.clear()
                    await send({"type": "fault", "code": "hidden", "log": None})
            elif action == "ping":
                await send({"type": "pong", "t": msg.get("t")})
            elif action == "pause":
                state["paused"] = bool(msg.get("paused"))
            elif action == "record_start":
                if not can_record:
                    await send({"type": "error", "message": "Your role cannot record sessions"})
                    continue
                await stop_recording()
                meta = stream.params.as_dict() if state["mode"] == "simulation" else {}
                try:
                    state["recorder"] = await asyncio.to_thread(
                        Recorder, user, str(msg.get("name", "")), str(msg.get("experiment", "")), state["mode"], meta)
                except RuntimeError as exc:
                    await send({"type": "error", "message": str(exc)})
                await recording_status()
            elif action in ("record_pause", "record_resume") and state["recorder"]:
                state["recorder"].paused = action == "record_pause"
                await recording_status()
            elif action == "record_stop":
                sid = await stop_recording()
                await recording_status()
                if sid:
                    await send({"type": "notice", "message": f"Recording saved (session {sid})", "session_id": sid})

    await send({"type": "ready", "mode": state["mode"], "params": stream.params.as_dict()})
    await send({"type": "hardware_status", "status": serial_service.status()})
    tasks = [asyncio.create_task(f()) for f in (consume, produce_simulation, produce_hardware)]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for t in done:
            exc = t.exception()
            if exc and not isinstance(exc, (WebSocketDisconnect, RuntimeError, ValueError)):
                raise exc
    finally:
        for t in tasks:
            t.cancel()
        hub.unsubscribe(queue)
        await stop_recording()
        try:
            await ws.close()
        except RuntimeError:
            pass
