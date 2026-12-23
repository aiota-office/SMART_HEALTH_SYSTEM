"""Server-side administration commands.

  python -m app.cli create-admin <username> "<Full Name>"     (run from backend/, prompts for a password)
  docker compose exec -w /app/backend backend python -m app.cli create-admin admin "Lab Admin"
"""
import argparse
import getpass
import sys

from sqlalchemy import select

from .api.auth import create_user
from .core.db import SessionLocal
from .main import migrate
from .models import Institution
from .schemas import Register
from .seed import seed


def create_admin(username: str, full_name: str, institution: str) -> int:
    password = getpass.getpass("New administrator password (min 10 characters): ")
    if password != getpass.getpass("Repeat password: "):
        print("Passwords do not match", file=sys.stderr)
        return 1
    data = Register(username=username, full_name=full_name, password=password)  # validates length and format
    migrate()
    with SessionLocal() as db:
        seed(db)
        inst = db.scalar(select(Institution).where(Institution.name == institution)) or Institution(name=institution)
        db.add(inst)
        db.flush()
        create_user(db, data, "system_admin", institution_id=inst.id)
    print(f"Administrator '{username}' created.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    admin = sub.add_parser("create-admin", help="Create a system administrator account")
    admin.add_argument("username")
    admin.add_argument("full_name")
    admin.add_argument("--institution", default="My Institution")
    args = parser.parse_args()
    try:
        return create_admin(args.username, args.full_name, args.institution)
    except Exception as exc:  # pydantic validation or duplicate username
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
