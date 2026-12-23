from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import schemas
from ..core.config import get_settings
from ..core.db import get_db
from ..core.security import (audit, client_ip, create_token, current_user, has_permission, hash_password,
                             login_limiter, permissions_of, require, verify_password)
from ..models import Institution, Role, Student, User

router = APIRouter()


def public_user(u: User) -> dict:
    return {"id": u.id, "username": u.username, "full_name": u.full_name, "role": u.role.name,
            "permissions": sorted(permissions_of(u)), "batch_id": u.batch_id,
            "institution_id": u.institution_id, "active": u.active, "ai_consent": u.ai_consent}


def create_user(db: Session, data: schemas.Register, role: str, **extra) -> User:
    if db.scalar(select(User.id).where(func.lower(User.username) == data.username.lower())):
        raise HTTPException(409, "That username is already taken")
    roll = extra.pop("roll_number", "")
    user = User(username=data.username, full_name=data.full_name, password_hash=hash_password(data.password),
                role=db.scalar(select(Role).where(Role.name == role)), **extra)
    db.add(user)
    db.flush()
    if role == "student":
        db.add(Student(user_id=user.id, roll_number=roll))
    db.commit()
    return user


@router.get("/auth/status")
def status(db: Session = Depends(get_db)):
    settings = get_settings()
    needs_setup = not db.scalar(select(func.count(User.id)))
    out = {"needs_setup": needs_setup, "demo_mode": settings.demo_mode}
    if settings.demo_mode:
        out["demo_accounts"] = ["admin", "faculty", "student", "demo"]
    return out


@router.post("/auth/setup", status_code=201)
def setup(data: schemas.Register, request: Request, db: Session = Depends(get_db)):
    """One-time creation of the first administrator, only from the server itself."""
    if db.scalar(select(func.count(User.id))):
        raise HTTPException(409, "Setup has already been completed")
    if client_ip(request) not in ("127.0.0.1", "::1", "testclient"):
        raise HTTPException(403, "First-time setup must be done on the server itself, or run: python -m app.cli create-admin")
    institution = db.scalar(select(Institution)) or Institution(name="My Institution")
    db.add(institution)
    db.flush()
    user = create_user(db, data, "system_admin", institution_id=institution.id)
    audit(db, user, "setup.completed")
    return {"token": create_token(user), "user": public_user(user)}


@router.post("/auth/login")
def login(data: schemas.Login, request: Request, db: Session = Depends(get_db)):
    login_limiter.check(f"{client_ip(request)}:{data.username.lower()}")
    user = db.scalar(select(User).where(func.lower(User.username) == data.username.lower()))
    if not user or not user.active or not verify_password(data.password, user.password_hash):
        audit(db, None, "auth.failed", data.username)
        raise HTTPException(401, "Incorrect username or password")
    audit(db, user, "auth.login")
    return {"token": create_token(user), "user": public_user(user)}


@router.get("/auth/me")
def me(user: User = Depends(current_user)):
    return public_user(user)


@router.post("/auth/logout", status_code=204)
def logout(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Signs the user out everywhere by invalidating issued tokens."""
    db.get(User, user.id).token_version += 1
    db.commit()


@router.post("/auth/password", status_code=204)
def change_password(data: schemas.PasswordChange, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(User, user.id)
    if not verify_password(data.current, row.password_hash):
        raise HTTPException(400, "Current password is incorrect")
    row.password_hash = hash_password(data.new)
    row.token_version += 1
    db.commit()


@router.put("/auth/consent")
def consent(data: schemas.Consent, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.get(User, user.id).ai_consent = data.ai_consent
    db.commit()
    audit(db, user, "consent.ai", str(data.ai_consent))
    return {"ai_consent": data.ai_consent}


@router.get("/users")
def users(user: User = Depends(require("students.review")), db: Session = Depends(get_db),
          limit: int = 100, offset: int = 0):
    query = select(User).order_by(User.username)
    if user.role.name != "system_admin":
        query = query.where(User.institution_id == user.institution_id)
    return [public_user(u) for u in db.scalars(query.limit(min(limit, 200)).offset(offset))]


@router.post("/users", status_code=201)
def add_user(data: schemas.UserCreate, user: User = Depends(require("users.manage")), db: Session = Depends(get_db)):
    institution_id = data.institution_id or user.institution_id
    if user.role.name != "system_admin":
        if data.role == "system_admin" or institution_id != user.institution_id:
            raise HTTPException(403, "You can only create users in your own institution")
    created = create_user(db, data, data.role, institution_id=institution_id, batch_id=data.batch_id,
                          roll_number=data.roll_number)
    audit(db, user, "user.created", f"{created.username}:{data.role}")
    return public_user(created)


@router.patch("/users/{user_id}")
def update_user(user_id: int, data: schemas.UserUpdate, user: User = Depends(require("users.manage")),
                db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target or (user.role.name != "system_admin" and target.institution_id != user.institution_id):
        raise HTTPException(404, "User not found")
    if not has_permission(user, "*") and (target.role.name == "system_admin" or data.role == "system_admin"):
        raise HTTPException(403, "Only a system administrator can manage system administrators")
    if target.id == user.id and (data.active is False or data.role):
        raise HTTPException(400, "You cannot deactivate or change the role of your own account")
    if data.active is not None:
        target.active = data.active
        target.token_version += 1
    if data.role:
        target.role = db.scalar(select(Role).where(Role.name == data.role))
    if "batch_id" in data.model_fields_set:
        target.batch_id = data.batch_id
    db.commit()
    audit(db, user, "user.updated", target.username)
    return public_user(target)
