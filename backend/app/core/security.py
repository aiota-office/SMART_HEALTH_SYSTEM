"""Password hashing, bearer tokens, permission checks and simple rate limiting.

Tokens travel in the Authorization header (never a cookie), so browsers cannot be tricked
into sending them cross-site and no CSRF token is needed.
"""
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, InvalidHashError
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from ..models import AuditLog, User
from .config import get_settings
from .db import get_db

_hasher = PasswordHasher()
_bearer = HTTPBearer(auto_error=False)

ADMIN = "system_admin"
ROLE_PERMISSIONS: dict[str, set[str]] = {
    "system_admin": {"*"},
    "institution_admin": {"users.manage", "courses.manage", "devices.manage", "calibration.manage",
                          "content.manage", "students.review", "sessions.record", "audit.read", "learn", "hardware.connect",
                          "firmware.flash"},
    "faculty": {"content.manage", "students.review", "sessions.record", "learn", "calibration.manage",
                "courses.read", "hardware.connect", "firmware.flash"},
    "technician": {"devices.manage", "calibration.manage", "sessions.record", "learn", "hardware.connect"},
    "student": {"sessions.record", "learn", "hardware.connect"},
    "viewer": set(),
}


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    try:
        return _hasher.verify(hashed, password)
    except (VerificationError, InvalidHashError):
        return False


def create_token(user: User) -> str:
    settings = get_settings()
    payload = {
        "sub": str(user.id),
        "ver": user.token_version,
        "exp": datetime.now(timezone.utc) + timedelta(hours=settings.token_hours),
    }
    return jwt.encode(payload, settings.signing_key(), algorithm="HS256")


def user_from_token(db: Session, token: str) -> User | None:
    try:
        payload = jwt.decode(token, get_settings().signing_key(), algorithms=["HS256"])
        user = db.get(User, int(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        return None
    if not user or not user.active or user.token_version != payload.get("ver"):
        return None
    return user


def permissions_of(user: User) -> set[str]:
    return {p.code for p in user.role.permissions}


def has_permission(user: User, code: str) -> bool:
    granted = permissions_of(user)
    return "*" in granted or code in granted


def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    user = user_from_token(db, creds.credentials) if creds else None
    if not user:
        raise HTTPException(401, "Authentication required")
    return user


def require(code: str):
    def dependency(user: User = Depends(current_user)) -> User:
        if not has_permission(user, code):
            raise HTTPException(403, f"Your role does not allow this action ({code})")
        return user

    return dependency


class RateLimiter:
    def __init__(self, limit: int, window_s: float):
        self.limit, self.window = limit, window_s
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        q = self.hits[key]
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.limit:
            raise HTTPException(429, "Too many requests, please wait and try again")
        q.append(now)


login_limiter = RateLimiter(10, 60)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def audit(db: Session, user: User | None, action: str, detail: str = "") -> None:
    db.add(AuditLog(user_id=user.id if user else None, action=action, detail=detail[:400]))
    db.commit()
