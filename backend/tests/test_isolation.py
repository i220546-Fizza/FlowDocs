"""One company must never see or change another company's records."""

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.core.database import Base, SessionLocal, engine
from app.modules.identity.models import Role, User


def test_database_role_cannot_bypass_row_security():
    with engine.connect() as connection:
        row = connection.execute(
            text("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")
        ).one()
    assert tuple(row) == (False, False), "Run the API and tests as a non-superuser role"


def test_every_table_has_forced_row_security():
    with engine.connect() as connection:
        protected = set(
            connection.execute(
                text("SELECT relname FROM pg_class WHERE relrowsecurity AND relforcerowsecurity")
            ).scalars()
        )
    assert set(Base.metadata.tables) - protected == set()


def test_queries_without_a_company_see_nothing(owner):
    with SessionLocal() as session:
        assert session.scalars(select(User)).all() == []


def test_a_session_only_sees_its_company(make_company):
    first, second = make_company("First"), make_company("Second")
    with SessionLocal(info={"company_id": first.user["company_id"]}) as session:
        assert [u.email for u in session.scalars(select(User))] == [first.email]
        assert session.get(Role, second.role_id("Employee")) is None


def test_database_refuses_writing_into_another_company(make_company):
    first, second = make_company("First"), make_company("Second")
    with SessionLocal(info={"company_id": first.user["company_id"]}) as session:
        session.add(Role(company_id=second.user["company_id"], name="Planted"))
        with pytest.raises(DBAPIError, match="row-level security"):
            session.flush()


def test_api_refuses_other_companys_ids(make_company):
    first, second = make_company("First"), make_company("Second")
    their_user = second.user["id"]
    their_role = second.role_id("Employee")
    custom = second.post("/roles", json={"name": "Theirs", "permissions": []}).json()["id"]
    invite = second.post(
        "/invitations", json={"email": "t@example.com", "role_id": their_role}
    ).json()["id"]
    their_session = second.get("/auth/sessions").json()[0]["id"]
    role_body = {"name": "Mine", "permissions": []}
    my_role = first.role_id("Employee")

    attempts = [
        first.patch(f"/users/{their_user}", json={"name": "Hacked"}),
        first.patch(f"/users/{first.user['id']}", json={"role_ids": [their_role]}),
        first.put(f"/roles/{custom}", json=role_body),
        first.delete(f"/roles/{custom}"),
        first.delete(f"/invitations/{invite}"),
        first.post("/invitations", json={"email": "z@example.com", "role_id": their_role}),
        first.delete(f"/auth/sessions/{their_session}"),
    ]
    assert [a.status_code for a in attempts] == [404] * len(attempts)
    assert my_role != their_role
    assert [u["email"] for u in first.get("/users").json()] == [first.email]
    assert first.get("/invitations").json() == []
    assert first.get("/company").json()["name"] == "First"
    assert second.get("/auth/me").status_code == 200


def test_audit_log_cannot_be_rewritten(owner):
    with SessionLocal(info={"company_id": owner.user["company_id"]}) as session:
        assert session.execute(text("DELETE FROM audit_logs")).rowcount == 0
        assert session.execute(text("UPDATE audit_logs SET action = 'x'")).rowcount == 0
