"""Firmware page: list the bundled ESP32 images and upload one to a board on a USB port (admin and faculty)."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import schemas
from ..acquisition.flasher import FlashError, flasher
from ..core.db import get_db
from ..core.security import audit, require
from ..models import User

router = APIRouter(prefix="/firmware")


@router.get("/images")
def images(user: User = Depends(require("firmware.flash"))):
    m = flasher.manifest()
    return {"images": flasher.images(), "built_at": m.get("built_at"), "source_revision": m.get("source_revision"),
            "toolchain": m.get("toolchain")}


@router.post("/flash", status_code=202)
def flash(data: schemas.FirmwareFlash, user: User = Depends(require("firmware.flash")), db: Session = Depends(get_db)):
    try:
        job = flasher.start(data.image, data.port)
    except FlashError as exc:
        raise HTTPException(409, str(exc)) from exc
    audit(db, user, "firmware.flash", f"{data.image} -> {data.port}")
    return job.public()


@router.get("/job")
def current_job(user: User = Depends(require("firmware.flash"))):
    return flasher.job.public() if flasher.job else None
