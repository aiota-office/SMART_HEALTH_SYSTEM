"""XP, levels and badges. Awarded only for verified learning activity, never physiological values."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Achievement, StudentProgress

XP = {"experiment": 50, "quiz": 30, "fault": 25, "anatomy": 5}
BADGES = {
    "biomedical_explorer": ("Biomedical Explorer", "Submit observations for 3 experiments"),
    "signal_specialist": ("Signal Processing Specialist", "Submit observations for ECG, EEG and EMG"),
    "iot_engineer": ("IoT Engineer", "Submit observations for a hardware-mode recording"),
    "anatomy_explorer": ("Anatomy Explorer", "Explore 6 different organs or systems"),
    "troubleshooting_expert": ("Troubleshooting Expert", "Diagnose 5 different simulated faults"),
}


def level_for(xp: int) -> int:
    return 1 + int((xp / 100) ** 0.5)


def award(db: Session, user_id: int, activity: str, ref: str, xp: int | None = None) -> int:
    """Idempotent per (user, activity, ref). Returns XP newly granted."""
    exists = db.scalar(select(StudentProgress.id).where(
        StudentProgress.user_id == user_id, StudentProgress.activity == activity, StudentProgress.ref == ref))
    if exists:
        return 0
    amount = XP.get(activity, 0) if xp is None else xp
    db.add(StudentProgress(user_id=user_id, activity=activity, ref=ref, xp=amount))
    db.commit()
    _badges(db, user_id)
    return amount


def _badges(db: Session, user_id: int) -> None:
    rows = db.execute(select(StudentProgress.activity, StudentProgress.ref).where(
        StudentProgress.user_id == user_id)).all()
    by: dict[str, set[str]] = {}
    for activity, ref in rows:
        by.setdefault(activity, set()).add(ref)
    experiments = by.get("experiment", set())
    earned = {
        "biomedical_explorer": len(experiments) >= 3,
        "signal_specialist": {"ecg", "eeg", "emg"} <= experiments,
        "iot_engineer": bool(by.get("hardware")),
        "anatomy_explorer": len(by.get("anatomy", set())) >= 6,
        "troubleshooting_expert": len(by.get("fault", set())) >= 5,
    }
    have = set(db.scalars(select(Achievement.badge).where(Achievement.user_id == user_id)))
    db.add_all(Achievement(user_id=user_id, badge=b) for b, ok in earned.items() if ok and b not in have)
    db.commit()


def total_xp(db: Session, user_id: int) -> int:
    return int(db.scalar(select(func.coalesce(func.sum(StudentProgress.xp), 0)).where(
        StudentProgress.user_id == user_id)) or 0)
