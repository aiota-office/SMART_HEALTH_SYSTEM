"""Idempotent reference data; demo accounts only in explicit demo mode."""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .ai import assistant
from .content.experiments import EXPERIMENTS
from .content.hardware import COMPLIANCE, INVENTORY
from .core.config import get_settings
from .core.security import ROLE_PERMISSIONS, hash_password
from .models import (AppSetting, Batch, Course, Device, ExperimentDefinition, Institution, KnowledgeDocument,
                     Permission, Question, Quiz, Role, Sensor, Student, User)


def seed(db: Session) -> None:
    permissions = {p.code: p for p in db.scalars(select(Permission))}
    for code in sorted(set().union(*ROLE_PERMISSIONS.values())):
        if code not in permissions:
            permissions[code] = Permission(code=code)
            db.add(permissions[code])
    roles = {r.name: r for r in db.scalars(select(Role))}
    for name, codes in ROLE_PERMISSIONS.items():
        role = roles.get(name) or Role(name=name)
        role.permissions = [permissions[c] for c in sorted(codes)]
        db.add(role)

    known = set(db.scalars(select(ExperimentDefinition.code)))
    db.add_all(ExperimentDefinition(code=e["code"], title=e["title"]) for e in EXPERIMENTS if e["code"] not in known)

    sensors = set(db.scalars(select(Sensor.sensor_uid)))
    db.add_all(Sensor(sensor_uid=u, name=n, sku=s, sensor_type=t, quantity=q)
               for u, n, s, t, q, _ in INVENTORY if u not in sensors)

    if not db.scalar(select(func.count(Quiz.id))):
        for exp in EXPERIMENTS:
            if len(exp["viva"]) < 2:
                continue
            questions = []
            others = [v["a"] for e in EXPERIMENTS if e is not exp for v in e["viva"]]
            for i, v in enumerate(exp["viva"]):
                wrong = [others[(i * 7 + k * 5 + len(exp["code"])) % len(others)] for k in range(3)]
                options = list(dict.fromkeys(wrong))[:3]
                position = (i + len(exp["code"])) % (len(options) + 1)
                options.insert(position, v["a"])
                questions.append(Question(text=v["q"], options=options, correct_index=position, explanation=v["a"]))
            db.add(Quiz(title=f"{exp['title']} - check", experiment_code=exp["code"], questions=questions))

    if not db.scalar(select(func.count(KnowledgeDocument.id))):
        docs = [KnowledgeDocument(
            title=e["title"], source=f"Experiment manual: {e['code']}",
            body="\n\n".join([e["objective"], e["theory"], e["principle"], e["sensor"], e["analysis"],
                              "Setup: " + " ".join(e["setup"]), "Calibration: " + e["calibration"],
                              "Troubleshooting: " + " ".join(e["troubleshooting"]),
                              "Safety: " + " ".join(e["safety"])])) for e in EXPERIMENTS]
        docs.append(KnowledgeDocument(title="Client specification compliance", source="Compliance tracker",
                                      body="\n\n".join(f"{r}: {s}. {p} {a}" for r, s, p, a in COMPLIANCE)))
        db.add_all(docs)
        db.flush()
        for doc in docs:
            assistant.reindex(db, doc)
    db.commit()

    if get_settings().demo_mode and not db.scalar(select(func.count(User.id))):
        _demo(db)


def _demo(db: Session) -> None:
    roles = {r.name: r for r in db.scalars(select(Role))}
    institution = db.scalar(select(Institution)) or Institution(name="AIOTA Demo Institute")
    db.add(institution)
    db.flush()
    course = Course(name="Biomedical Instrumentation", institution_id=institution.id)
    db.add(course)
    db.flush()
    batch = Batch(name="Demo batch", course_id=course.id)
    db.add(batch)
    db.flush()
    hashed = hash_password(get_settings().demo_password)
    for username, full, role in [("admin", "Demo Administrator", "system_admin"),
                                 ("faculty", "Demo Faculty", "faculty"),
                                 ("student", "Demo Student", "student"), ("demo", "Read-only Demo", "viewer")]:
        user = User(username=username, full_name=full, password_hash=hashed, role=roles[role],
                    institution_id=institution.id, batch_id=batch.id if role == "student" else None)
        db.add(user)
        db.flush()
        if role == "student":
            db.add(Student(user_id=user.id, roll_number="DEMO-001"))
    db.add(Device(device_uid="node-001", name="Demo bench node", controller="ESP32", group_name="Bench 1",
                  capabilities=["ECG", "TEMP"]))
    db.add(AppSetting(key="leaderboard", value={"enabled": False}))
    db.commit()
