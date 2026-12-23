"""Experiments, recordings, analytics, reports, calibration and compliance."""
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import schemas
from ..content.experiments import BY_CODE, EXPERIMENTS
from ..content.hardware import COMPLIANCE
from ..core.config import ROOT, get_settings
from ..core.db import get_db
from ..core.security import audit, current_user, has_permission, require
from ..models import (CalibrationProfile, ExperimentSession, Institution, Report, ScalarMeasurement, User,
                      WaveformChunk)
from ..reports import builder
from ..services import progress
from ..services.recorder import load_channel, storage_bytes
from ..signal_processing import dsp
from ..simulation.generators import CHANNELS

router = APIRouter()


# -------------------------------------------------------------------- experiments
@router.get("/experiments")
def experiments(user: User = Depends(current_user)):
    return [{k: e[k] for k in ("code", "title", "channel", "availability", "objective", "organs")}
            for e in EXPERIMENTS]


@router.get("/experiments/{code}")
def experiment(code: str, user: User = Depends(current_user)):
    exp = BY_CODE.get(code)
    if not exp:
        raise HTTPException(404, "Experiment not found")
    firmware = None
    if exp["firmware"]:
        path = ROOT / "firmware" / "sensor_examples" / exp["firmware"] / "src" / "main.cpp"
        if path.is_file():
            firmware = {"name": f"{exp['firmware']}.cpp", "code": path.read_text(encoding="utf-8")}
    fs, unit, _ = CHANNELS[exp["channel"]]
    return {**exp, "firmware_file": firmware, "sample_rate": fs, "unit": unit}


# -------------------------------------------------------------------- sessions
def visible_session(db: Session, user: User, session_id: int) -> ExperimentSession:
    """Owner, or a reviewer in the same institution. Others get 404 so ids are not probeable."""
    row = db.get(ExperimentSession, session_id)
    if row:
        if row.user_id == user.id:
            return row
        if has_permission(user, "students.review"):
            owner = db.get(User, row.user_id)
            if user.role.name == "system_admin" or owner.institution_id == user.institution_id:
                return row
    raise HTTPException(404, "Session not found")


def session_out(row: ExperimentSession, owner: str = "") -> dict:
    return {"id": row.id, "name": row.name, "experiment_code": row.experiment_code, "mode": row.mode,
            "user_id": row.user_id, "owner": owner, "started_at": row.created_at.isoformat() + "Z",
            "ended_at": row.ended_at.isoformat() + "Z" if row.ended_at else None, "duration_s": row.duration_s,
            "channels": row.channels, "summary": row.summary, "notes": row.notes,
            "observations": row.observations, "faculty_remarks": row.faculty_remarks, "grade": row.grade,
            "device_uid": row.device_uid}


@router.get("/sessions")
def sessions(user: User = Depends(current_user), db: Session = Depends(get_db), q: str = "",
             experiment: str = "", all_users: bool = False, limit: int = 50, offset: int = 0):
    query = select(ExperimentSession, User.username).join(User, User.id == ExperimentSession.user_id)
    if all_users and has_permission(user, "students.review"):
        if user.role.name != "system_admin":
            query = query.where(User.institution_id == user.institution_id)
    else:
        query = query.where(ExperimentSession.user_id == user.id)
    if q:
        query = query.where(ExperimentSession.name.contains(q, autoescape=True))
    if experiment:
        query = query.where(ExperimentSession.experiment_code == experiment)
    query = query.order_by(ExperimentSession.id.desc()).limit(min(max(limit, 1), 200)).offset(max(offset, 0))
    return [session_out(row, owner) for row, owner in db.execute(query)]


@router.get("/sessions/storage")
def storage(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"used_bytes": storage_bytes(db), "limit_bytes": get_settings().max_storage_mb * 1024 * 1024}


@router.get("/sessions/{session_id}")
def get_session(session_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return session_out(visible_session(db, user, session_id))


@router.patch("/sessions/{session_id}")
def update_session(session_id: int, data: schemas.SessionUpdate, user: User = Depends(require("sessions.record")),
                   db: Session = Depends(get_db)):
    row = visible_session(db, user, session_id)
    if row.user_id != user.id:
        raise HTTPException(403, "Only the owner can edit a session")
    for key, value in data.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(row, key, value)
    db.commit()
    gained = 0
    if row.experiment_code and row.ended_at and row.duration_s >= 5 and len(row.observations.strip()) >= 30:
        gained = progress.award(db, user.id, "experiment", row.experiment_code)
        if row.mode == "hardware":
            progress.award(db, user.id, "hardware", row.experiment_code, 25)
    return {**session_out(row), "xp_gained": gained}


@router.post("/sessions/{session_id}/review")
def review(session_id: int, data: schemas.Review, user: User = Depends(require("students.review")),
           db: Session = Depends(get_db)):
    row = visible_session(db, user, session_id)
    row.faculty_remarks, row.grade = data.remarks, data.grade
    db.commit()
    audit(db, user, "session.reviewed", str(session_id))
    return session_out(row)


@router.delete("/sessions/{session_id}", status_code=204)
def delete_session(session_id: int, user: User = Depends(require("sessions.record")), db: Session = Depends(get_db)):
    row = visible_session(db, user, session_id)
    if row.user_id != user.id and not has_permission(user, "users.manage"):
        raise HTTPException(403, "Only the owner or an administrator can delete a session")
    for model in (WaveformChunk, ScalarMeasurement, Report):
        db.execute(delete(model).where(model.session_id == row.id))
    db.delete(row)
    db.commit()
    audit(db, user, "session.deleted", str(session_id))


def _waves(db: Session, row: ExperimentSession) -> dict:
    out = {}
    for channel in row.channels:
        x, fs, unit = load_channel(db, row.id, channel)
        if x.size:
            out[channel] = (x, fs, unit)
    return out


@router.get("/waveforms/{session_id}/{channel}")
def waveform(session_id: int, channel: str, user: User = Depends(current_user), db: Session = Depends(get_db),
             start_s: float = 0, duration_s: float = 60):
    visible_session(db, user, session_id)
    x, fs, unit = load_channel(db, session_id, channel)
    if not x.size:
        raise HTTPException(404, "No samples for that channel")
    first = int(max(0, start_s) * fs)
    part = x[first: first + int(min(max(duration_s, 0), 120) * fs)]
    return {"sample_rate": fs, "unit": unit, "start_s": first / fs, "total_s": x.size / fs, "samples": part.tolist()}


# -------------------------------------------------------------------- analytics
def _analysis(channel: str, x, fs: float, steps: list[dict]) -> dict:
    try:
        y = dsp.apply_chain(x, fs, steps)
        freqs, amp = dsp.spectrum(y, fs)
        f, p = dsp.psd(y, fs)
        out = {"filtered": [round(float(v), 5) for v in y], "stats": dsp.basic_stats(y, fs),
               "quality": dsp.signal_quality(x, fs), "noise_sigma": dsp.noise_estimate(x),
               "spectrum": {"f": freqs.tolist(), "amplitude": amp.tolist()}, "psd": {"f": f.tolist(), "p": p.tolist()}}
        specific = {"ECG": dsp.heart_metrics, "EEG": dsp.eeg_bands, "EMG": dsp.emg_metrics, "EOG": dsp.eog_events,
                    "GSR": dsp.gsr_metrics}.get(channel)
        if channel == "RESP":
            out["specific"] = {"respiration_rate": dsp.respiration_rate(y, fs)}
        elif specific:
            out["specific"] = specific(y, fs)
        if channel == "EMG":
            out["envelope"] = dsp.emg_envelope(y, fs).tolist()
        return out
    except (dsp.DSPError, TypeError, KeyError) as exc:
        raise HTTPException(422, f"Analysis not possible: {exc}") from exc


@router.post("/analytics/analyze")
def analyze(data: schemas.AnalyzeRequest, user: User = Depends(current_user)):
    return _analysis(data.channel, data.samples, data.sample_rate, data.steps)


@router.post("/analytics/sessions/{session_id}")
def analyze_session(session_id: int, data: schemas.FilterRequest, user: User = Depends(current_user),
                    db: Session = Depends(get_db)):
    visible_session(db, user, session_id)
    x, fs, unit = load_channel(db, session_id, data.channel)
    if not x.size:
        raise HTTPException(404, "No samples for that channel")
    x = x[: int(fs * 60)]
    return {**_analysis(data.channel, x, fs, data.steps), "raw": x.tolist(), "sample_rate": fs, "unit": unit}


# -------------------------------------------------------------------- reports
@router.get("/reports/{session_id}.{fmt}")
def report(session_id: int, fmt: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if fmt not in builder.FORMATS:
        raise HTTPException(404, "Unknown report format")
    row = visible_session(db, user, session_id)
    owner = db.get(User, row.user_id)
    institution = db.get(Institution, owner.institution_id) if owner.institution_id else None
    exp = BY_CODE.get(row.experiment_code)
    calibration = db.get(CalibrationProfile, row.calibration_id) if row.calibration_id else None
    scalars = "\n".join(f"{k}: mean {v['mean']:.1f} {v['unit']} (min {v['min']:.1f}, max {v['max']:.1f})"
                        + (" [simulated]" if row.mode == "simulation" else "")
                        for k, v in row.summary.get("scalars", {}).items())
    waves = _waves(db, row)
    quality = "\n".join(f"{c}: {dsp.signal_quality(x, fs)['status']}" for c, (x, fs, _) in waves.items() if x.size >= 4)
    ctx = {
        "mode": row.mode,
        "fields": [
            ("Institution", institution.name if institution else "-"),
            ("Student", f"{owner.full_name} ({owner.username})"),
            ("Experiment", exp["title"] if exp else "Free recording"),
            ("Session", f"#{row.id} {row.name}"),
            ("Date and time (UTC)", row.created_at.strftime("%Y-%m-%d %H:%M:%S")),
            ("Duration", f"{row.duration_s} s"),
            ("Acquisition mode", row.mode),
            ("Device", row.device_uid or ("Software simulator" if row.mode == "simulation" else "-")),
            ("Calibration", f"Profile #{calibration.id} ({calibration.reference})" if calibration
             else "No calibration profile applied; values are in the stated units only"),
        ],
        "sections": [
            ("Objective", exp["objective"] if exp else "-"),
            ("Hardware used", ", ".join(exp["components"]) if exp and row.mode == "hardware" else
             "None (simulation)" if row.mode == "simulation" else "-"),
            ("Measurement method", exp["principle"] if exp else "-"),
            ("Sensor configuration", exp["sensor"] if exp else "-"),
            ("Calculated measurements", scalars or "-"),
            ("Signal quality notes", quality or "-"),
            ("Observations", row.observations),
            ("Notes and results", row.notes),
            ("Faculty remarks", (row.faculty_remarks or "-") + (f"\nGrade: {row.grade:g}" if row.grade is not None else "")),
        ],
    }
    make, mime = builder.FORMATS[fmt]
    body = make(ctx, waves)
    db.add(Report(session_id=row.id, user_id=user.id, format=fmt))
    db.commit()
    return Response(body, media_type=mime,
                    headers={"Content-Disposition": f'attachment; filename="aiota-session-{row.id}.{fmt}"'})


# -------------------------------------------------------------------- calibration
def calibration_out(c: CalibrationProfile) -> dict:
    keys = ("id", "sensor_uid", "device_uid", "offset", "gain", "baseline", "adc_reference_v", "adc_bits",
            "conversion_factor", "unit", "validated", "reference", "notes", "active")
    return {**{k: getattr(c, k) for k in keys}, "created_at": c.created_at.isoformat() + "Z"}


def convert(profile: CalibrationProfile | schemas.CalibrationIn, adc: float) -> dict:
    """Physical units are reported only for a validated profile; otherwise volts."""
    full = 2 ** profile.adc_bits - 1
    if not 0 <= adc <= full:
        raise ValueError(f"ADC value must be between 0 and {full}")
    volts = adc * profile.adc_reference_v / full
    if not profile.validated:
        return {"raw": adc, "volts": volts, "value": volts, "unit": "V"}
    value = (volts - profile.offset) * profile.gain * profile.conversion_factor - profile.baseline
    return {"raw": adc, "volts": volts, "value": value, "unit": profile.unit}


@router.get("/calibration")
def calibrations(sensor_uid: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    query = select(CalibrationProfile).order_by(CalibrationProfile.id.desc()).limit(200)
    if sensor_uid:
        query = query.where(CalibrationProfile.sensor_uid == sensor_uid)
    return [calibration_out(c) for c in db.scalars(query)]


def _activate(db: Session, profile: CalibrationProfile) -> None:
    for other in db.scalars(select(CalibrationProfile).where(
            CalibrationProfile.sensor_uid == profile.sensor_uid,
            CalibrationProfile.device_uid == profile.device_uid)):
        other.active = other is profile


@router.post("/calibration", status_code=201)
def add_calibration(data: schemas.CalibrationIn, user: User = Depends(require("calibration.manage")),
                    db: Session = Depends(get_db)):
    if data.validated and not data.reference.strip():
        raise HTTPException(422, "A validated profile needs a calibration reference")
    profile = CalibrationProfile(**data.model_dump(), created_by=user.id)
    db.add(profile)
    db.flush()
    _activate(db, profile)
    db.commit()
    audit(db, user, "calibration.created", f"{profile.sensor_uid}#{profile.id}")
    return calibration_out(profile)


@router.post("/calibration/{profile_id}/activate")
def activate(profile_id: int, user: User = Depends(require("calibration.manage")), db: Session = Depends(get_db)):
    profile = db.get(CalibrationProfile, profile_id)
    if not profile:
        raise HTTPException(404, "Profile not found")
    _activate(db, profile)
    db.commit()
    audit(db, user, "calibration.restored", f"{profile.sensor_uid}#{profile.id}")
    return calibration_out(profile)


@router.get("/calibration/{profile_id}/convert")
def convert_value(profile_id: int, adc: float, user: User = Depends(current_user), db: Session = Depends(get_db)):
    profile = db.get(CalibrationProfile, profile_id)
    if not profile:
        raise HTTPException(404, "Profile not found")
    try:
        return convert(profile, adc)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


# -------------------------------------------------------------------- compliance
@router.get("/compliance")
def compliance(user: User = Depends(current_user)):
    return [{"requirement": r, "status": s, "provided": p, "action": a} for r, s, p, a in COMPLIANCE]
