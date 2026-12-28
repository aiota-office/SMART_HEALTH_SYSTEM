import asyncio
import logging
from contextlib import asynccontextmanager

from alembic import command
from alembic.config import Config
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .acquisition.hub import hub
from .acquisition.serial_service import serial_service
from .api import auth, devices, firmware, hardware, lab, learning, ws
from .core.config import ROOT, get_settings
from .core.db import SessionLocal, get_db
from .core.security import audit, current_user, require
from .models import AppSetting, User
from .mqtt.client import mqtt_service
from .seed import seed

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


def migrate() -> None:
    cfg = Config(str(ROOT / "backend" / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "backend" / "migrations"))
    command.upgrade(cfg, "head")


@asynccontextmanager
async def lifespan(_: FastAPI):
    migrate()
    with SessionLocal() as db:
        seed(db)
    hub.loop = asyncio.get_running_loop()
    mqtt_service.start()
    yield
    mqtt_service.stop()
    serial_service.disconnect()


app = FastAPI(title="AIOTA Smart Health Lab API", version="0.1.0", lifespan=lifespan,
              docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_origins.split(","),
                   allow_methods=["*"], allow_headers=["Authorization", "Content-Type"],
                   expose_headers=["Content-Disposition"])


@app.middleware("http")
async def guard(request: Request, call_next):
    try:
        too_big = int(request.headers.get("content-length") or 0) > 4_000_000
    except ValueError:
        too_big = True
    if too_big:
        return JSONResponse({"detail": "Request body too large"}, status_code=413)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


api = APIRouter(prefix="/api/v1")
for module in (auth, devices, firmware, hardware, lab, learning):
    api.include_router(module.router)

SETTING_KEYS = {"leaderboard"}


@api.get("/health")
def liveness():
    return {"status": "ok"}


@api.get("/settings")
def read_settings(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {s.key: s.value for s in db.scalars(select(AppSetting))}


@api.put("/settings/{key}")
def write_setting(key: str, value: dict, user: User = Depends(require("users.manage")), db: Session = Depends(get_db)):
    if key not in SETTING_KEYS:
        raise HTTPException(404, "Unknown setting")
    row = db.scalar(select(AppSetting).where(AppSetting.key == key)) or AppSetting(key=key, value={})
    row.value = {"enabled": bool(value.get("enabled"))}
    db.add(row)
    db.commit()
    audit(db, user, "settings.changed", key)
    return row.value


app.include_router(api)
app.include_router(ws.router, prefix="/api/v1")


@app.get("/{path:path}", include_in_schema=False)
def spa(path: str):
    """Serve the built frontend (single-process deployment without Nginx)."""
    dist = get_settings().frontend_dist.resolve()
    if path.startswith("api/") or not (dist / "index.html").is_file():
        raise HTTPException(404, "Not found")
    target = (dist / path).resolve()
    if target.is_file() and target.is_relative_to(dist):
        return FileResponse(target)
    return FileResponse(dist / "index.html")
