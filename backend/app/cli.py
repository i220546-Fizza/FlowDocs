"""Commands run by whoever operates the server: python -m app.cli operator you@example.com"""

import argparse
import sys

from sqlalchemy import select

import app.models  # noqa: F401
from app.core.database import SessionLocal
from app.modules.audit import service as audit
from app.modules.identity.models import User


def set_operator(email: str, on: bool) -> bool:
    with SessionLocal(info={"system": True}) as db:
        user = db.scalar(select(User).where(User.email == email, User.is_active))
        if not user:
            return False
        user.is_operator = on
        action = "operator.granted" if on else "operator.revoked"
        audit.record(db, user.company_id, None, action, "user", user.id)
        db.commit()
        return True


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    command = parser.add_subparsers(dest="command", required=True)
    grant = command.add_parser("operator", help="give or remove access to the operator console")
    grant.add_argument("email")
    grant.add_argument("--revoke", action="store_true")
    args = parser.parse_args()
    if not set_operator(args.email, not args.revoke):
        sys.exit("No active account has that email address.")
    print("Done.")


if __name__ == "__main__":
    main()
