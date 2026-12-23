"""Courses, assignments, quizzes, progress, fault challenges and the assistant."""
import random
from datetime import timedelta

import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import schemas
from ..ai import assistant
from ..content.experiments import BY_CODE
from ..content.faults import FAULTS
from ..core.config import get_settings
from ..core.db import get_db
from ..core.security import RateLimiter, audit, current_user, require
from ..models import (Achievement, AIConversation, Batch, Course, ExperimentAssignment, ExperimentSession,
                      FaultScenario, Institution, KnowledgeDocument, Question, Quiz, QuizAttempt, StudentProgress,
                      User, utcnow)
from ..services import progress
from .lab import visible_session

router = APIRouter()
ask_limiter = RateLimiter(20, 60)


# -------------------------------------------------------------------- courses
@router.get("/learning/structure")
def structure(user: User = Depends(current_user), db: Session = Depends(get_db)):
    courses = select(Course)
    if user.role.name != "system_admin":
        courses = courses.where(Course.institution_id == user.institution_id)
    courses = db.scalars(courses).all()
    batches = db.scalars(select(Batch).where(Batch.course_id.in_([c.id for c in courses]))).all()
    institutions = db.scalars(select(Institution)).all() if user.role.name == "system_admin" else []
    return {"institutions": [{"id": i.id, "name": i.name} for i in institutions],
            "courses": [{"id": c.id, "name": c.name, "institution_id": c.institution_id} for c in courses],
            "batches": [{"id": b.id, "name": b.name, "course_id": b.course_id} for b in batches]}


def _own_course(db: Session, user: User, course_id: int) -> Course:
    course = db.get(Course, course_id)
    if not course or (user.role.name != "system_admin" and course.institution_id != user.institution_id):
        raise HTTPException(404, "Course not found")
    return course


@router.post("/learning/institutions", status_code=201)
def add_institution(data: schemas.NamedItem, user: User = Depends(require("*")), db: Session = Depends(get_db)):
    if db.scalar(select(Institution.id).where(Institution.name == data.name)):
        raise HTTPException(409, "Institution already exists")
    row = Institution(name=data.name)
    db.add(row)
    db.commit()
    return {"id": row.id}


@router.post("/learning/courses", status_code=201)
def add_course(data: schemas.NamedItem, user: User = Depends(require("courses.manage")), db: Session = Depends(get_db)):
    institution = data.parent_id if user.role.name == "system_admin" and data.parent_id else user.institution_id
    if not institution or not db.get(Institution, institution):
        raise HTTPException(422, "Choose an institution")
    row = Course(name=data.name, institution_id=institution)
    db.add(row)
    db.commit()
    return {"id": row.id}


@router.post("/learning/batches", status_code=201)
def add_batch(data: schemas.NamedItem, user: User = Depends(require("courses.manage")), db: Session = Depends(get_db)):
    row = Batch(name=data.name, course_id=_own_course(db, user, data.parent_id or 0).id)
    db.add(row)
    db.commit()
    return {"id": row.id}


@router.get("/learning/assignments")
def assignments(user: User = Depends(current_user), db: Session = Depends(get_db)):
    query = select(ExperimentAssignment, Batch.name).join(Batch).join(Course)
    if user.role.name == "student":
        query = query.where(ExperimentAssignment.batch_id == (user.batch_id or 0))
    elif user.role.name != "system_admin":
        query = query.where(Course.institution_id == user.institution_id)
    done = set(db.scalars(select(StudentProgress.ref).where(
        StudentProgress.user_id == user.id, StudentProgress.activity == "experiment")))
    return [{"id": a.id, "experiment_code": a.experiment_code, "batch": batch, "instructions": a.instructions,
             "due_date": a.due_date, "title": BY_CODE.get(a.experiment_code, {}).get("title", a.experiment_code),
             "completed": a.experiment_code in done}
            for a, batch in db.execute(query.order_by(ExperimentAssignment.id.desc()))]


@router.post("/learning/assignments", status_code=201)
def assign(data: schemas.Assignment, user: User = Depends(require("content.manage")), db: Session = Depends(get_db)):
    if data.experiment_code not in BY_CODE:
        raise HTTPException(422, "Unknown experiment")
    batch = db.get(Batch, data.batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found")
    _own_course(db, user, batch.course_id)
    row = ExperimentAssignment(**data.model_dump(), assigned_by=user.id)
    db.add(row)
    db.commit()
    audit(db, user, "assignment.created", f"{data.experiment_code}->{data.batch_id}")
    return {"id": row.id}


@router.get("/learning/progress")
def my_progress(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(StudentProgress).where(StudentProgress.user_id == user.id)
                      .order_by(StudentProgress.id.desc())).all()
    days = {r.created_at.date() for r in rows}
    day, streak = utcnow().date(), 0
    if day not in days:
        day -= timedelta(days=1)
    while day in days:
        streak += 1
        day -= timedelta(days=1)
    xp = sum(r.xp for r in rows)
    return {"xp": xp, "level": progress.level_for(xp), "streak_days": streak,
            "activities": [{"activity": r.activity, "ref": r.ref, "xp": r.xp,
                            "at": r.created_at.isoformat() + "Z"} for r in rows[:100]]}


@router.post("/learning/anatomy")
def explored(data: schemas.Anatomy, user: User = Depends(require("learn")), db: Session = Depends(get_db)):
    organs = {"heart", "brain", "eyes", "muscles", "lungs", "skin", "circulatory", "respiratory", "nervous",
              "skeletal"}
    if data.organ not in organs:
        raise HTTPException(422, "Unknown organ")
    return {"xp_gained": progress.award(db, user.id, "anatomy", data.organ)}


@router.get("/achievements")
def achievements(user: User = Depends(current_user), db: Session = Depends(get_db)):
    have = {a.badge: a.created_at.isoformat() + "Z" for a in
            db.scalars(select(Achievement).where(Achievement.user_id == user.id))}
    return [{"badge": code, "name": name, "how": how, "earned_at": have.get(code)}
            for code, (name, how) in progress.BADGES.items()]


@router.get("/achievements/leaderboard")
def leaderboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Only within the viewer's own batch, and only when an administrator has enabled it."""
    from ..models import AppSetting

    setting = db.scalar(select(AppSetting).where(AppSetting.key == "leaderboard"))
    if not (setting and setting.value.get("enabled")) or not user.batch_id:
        return {"enabled": False, "rows": []}
    total = func.sum(StudentProgress.xp)
    rows = db.execute(select(User.username, total).join(StudentProgress, StudentProgress.user_id == User.id)
                      .where(User.batch_id == user.batch_id).group_by(User.id).order_by(total.desc()).limit(10))
    return {"enabled": True, "rows": [{"username": u, "xp": x} for u, x in rows]}


# -------------------------------------------------------------------- quizzes
@router.get("/quizzes")
def quizzes(user: User = Depends(current_user), db: Session = Depends(get_db)):
    best = dict(db.execute(select(QuizAttempt.quiz_id, func.max(QuizAttempt.score))
                           .where(QuizAttempt.user_id == user.id).group_by(QuizAttempt.quiz_id)).all())
    return [{"id": q.id, "title": q.title, "experiment_code": q.experiment_code, "questions": len(q.questions),
             "best_score": best.get(q.id)} for q in db.scalars(select(Quiz).order_by(Quiz.id))]


@router.get("/quizzes/{quiz_id}")
def quiz(quiz_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(Quiz, quiz_id)
    if not row:
        raise HTTPException(404, "Quiz not found")
    return {"id": row.id, "title": row.title,  # correct answers are deliberately not sent
            "questions": [{"text": q.text, "options": q.options} for q in row.questions]}


@router.post("/quizzes", status_code=201)
def add_quiz(data: schemas.QuizIn, user: User = Depends(require("content.manage")), db: Session = Depends(get_db)):
    if any(q.correct_index >= len(q.options) for q in data.questions):
        raise HTTPException(422, "correct_index is outside the options")
    row = Quiz(title=data.title, experiment_code=data.experiment_code, created_by=user.id,
               questions=[Question(**q.model_dump()) for q in data.questions])
    db.add(row)
    db.commit()
    return {"id": row.id}


@router.post("/quizzes/{quiz_id}/attempt")
def attempt(quiz_id: int, data: schemas.Answers, user: User = Depends(require("learn")), db: Session = Depends(get_db)):
    row = db.get(Quiz, quiz_id)
    if not row:
        raise HTTPException(404, "Quiz not found")
    if len(data.answers) != len(row.questions):
        raise HTTPException(422, "Answer every question")
    results = [{"correct": a == q.correct_index, "correct_index": q.correct_index, "explanation": q.explanation}
               for a, q in zip(data.answers, row.questions)]
    score = sum(r["correct"] for r in results)
    db.add(QuizAttempt(quiz_id=quiz_id, user_id=user.id, answers=data.answers, score=score, total=len(results)))
    db.commit()
    gained = progress.award(db, user.id, "quiz", str(quiz_id)) if score / len(results) >= 0.6 else 0
    return {"score": score, "total": len(results), "results": results, "xp_gained": gained}


# -------------------------------------------------------------------- faults
@router.get("/faults")
def faults(user: User = Depends(current_user)):
    return [{"code": c, "title": f[0], "explanation": f[4]} for c, f in FAULTS.items()]


@router.post("/faults/challenge", status_code=201)
def challenge(user: User = Depends(require("learn")), db: Session = Depends(get_db)):
    row = FaultScenario(user_id=user.id, fault_code=random.choice(list(FAULTS)), seed=random.randrange(2**31))
    db.add(row)
    db.commit()
    return {"id": row.id}


def _challenge(db: Session, user: User, challenge_id: int) -> FaultScenario:
    row = db.get(FaultScenario, challenge_id)
    if not row or row.user_id != user.id:
        raise HTTPException(404, "Challenge not found")
    return row


@router.post("/faults/challenge/{challenge_id}/hint")
def hint(challenge_id: int, user: User = Depends(require("learn")), db: Session = Depends(get_db)):
    row = _challenge(db, user, challenge_id)
    _, _, log_line, text, _ = FAULTS[row.fault_code]
    row.hints_used = min(2, row.hints_used + 1)
    db.commit()
    return {"hint": text if row.hints_used == 1 else f"System log: {log_line}", "hints_used": row.hints_used}


@router.post("/faults/challenge/{challenge_id}/answer")
def answer(challenge_id: int, data: schemas.FaultAnswer, user: User = Depends(require("learn")),
           db: Session = Depends(get_db)):
    row = _challenge(db, user, challenge_id)
    if row.answered:
        raise HTTPException(409, "This challenge has already been answered")
    chosen = FAULTS.get(data.fault_code)
    if not chosen:
        raise HTTPException(422, "Unknown fault")
    actual = FAULTS[row.fault_code]
    # Faults that look identical on screen (same simulated effect) are all accepted.
    row.answered, row.correct = True, chosen[1] == actual[1]
    row.score = max(40, 100 - 25 * row.hints_used) if row.correct else 0
    db.commit()
    gained = progress.award(db, user.id, "fault", row.fault_code) if row.correct else 0
    return {"correct": row.correct, "score": row.score, "xp_gained": gained, "actual": row.fault_code,
            "title": actual[0], "explanation": actual[4]}


# -------------------------------------------------------------------- assistant
@router.get("/assistant/status")
def assistant_status(user: User = Depends(current_user)):
    return {"external_available": assistant.external_configured(), "consent": user.ai_consent,
            "model": get_settings().ai_model or None}


@router.post("/assistant/ask")
def ask(data: schemas.Ask, user: User = Depends(require("learn")), db: Session = Depends(get_db)):
    ask_limiter.check(str(user.id))
    if assistant.MEDICAL.search(data.question):
        return {"answer": assistant.REFUSAL, "sources": [], "provider": "safety"}
    exp = BY_CODE.get(data.experiment_code)
    sources = assistant.search(db, f"{data.question} {exp['title'] if exp else ''}")
    context = ""
    if data.session_id:
        session: ExperimentSession = visible_session(db, user, data.session_id)
        if data.share_recording:
            if session.user_id != user.id:
                raise HTTPException(403, "Only your own recording summary can be shared")
            context = (f"Recording summary (mode: {session.mode}, duration {session.duration_s} s): "
                       f"{session.summary.get('scalars', {})}")
    provider, answer_text, note = "local", None, None
    if data.use_external:
        if not assistant.external_configured():
            note = "No external AI provider is configured; showing local search."
        elif not user.ai_consent:
            raise HTTPException(403, "Allow external AI use in Settings first")
        else:
            since = utcnow() - timedelta(days=1)
            used = db.scalar(select(func.count(AIConversation.id)).where(
                AIConversation.user_id == user.id, AIConversation.provider == "external",
                AIConversation.created_at > since))
            if used >= get_settings().ai_daily_requests_per_user:
                raise HTTPException(429, "Daily AI request limit reached")
            try:
                answer_text, provider = assistant.external_answer(data.question, sources, context), "external"
                audit(db, user, "assistant.external", "with recording summary" if context else "question only")
            except (httpx.HTTPError, KeyError, IndexError, ValueError):
                note = "The external AI service could not be reached; showing local search."
    answer_text = answer_text or assistant.local_answer(sources)
    db.add(AIConversation(user_id=user.id, question=data.question, answer=answer_text, provider=provider))
    db.commit()
    return {"answer": answer_text, "provider": provider, "note": note,
            "sources": [{"n": i, "title": s["title"], "source": s["source"]} for i, s in enumerate(sources, 1)]}


@router.get("/assistant/documents")
def documents(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"id": d.id, "title": d.title, "source": d.source}
            for d in db.scalars(select(KnowledgeDocument).order_by(KnowledgeDocument.title))]


@router.post("/assistant/documents", status_code=201)
def add_document(data: schemas.Knowledge, user: User = Depends(require("content.manage")),
                 db: Session = Depends(get_db)):
    doc = KnowledgeDocument(**data.model_dump(), uploaded_by=user.id)
    db.add(doc)
    db.flush()
    assistant.reindex(db, doc)
    db.commit()
    audit(db, user, "knowledge.added", doc.title)
    return {"id": doc.id}
