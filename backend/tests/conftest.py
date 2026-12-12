import os
import secrets
import tempfile
from pathlib import Path

from dotenv import dotenv_values

# Tests use their own database and never read a developer's production values.
os.environ["FLOWDOCS_ENVIRONMENT"] = "test"
# The test database address comes from the environment or your .env. Without either, it is tried
# with no password. The keys are made up afresh for each run.
local = dotenv_values(Path(__file__).resolve().parents[2] / ".env")
os.environ["FLOWDOCS_DATABASE_URL"] = (
    os.environ.get("FLOWDOCS_TEST_DATABASE_URL")
    or local.get("FLOWDOCS_TEST_DATABASE_URL")
    or "postgresql+psycopg://flowdocs@localhost:5432/flowdocs_test"
)
os.environ["FLOWDOCS_SECRET_KEY"] = secrets.token_hex(32)
os.environ["FLOWDOCS_ENCRYPTION_KEY"] = secrets.token_hex(32)
os.environ["FLOWDOCS_RATE_LIMIT_ENABLED"] = "false"
os.environ["FLOWDOCS_SMTP_HOST"] = ""
os.environ["FLOWDOCS_STORAGE_DIR"] = tempfile.mkdtemp(prefix="flowdocs-test-")

import itertools  # noqa: E402
import re  # noqa: E402
from dataclasses import dataclass  # noqa: E402

import pytest  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

import app.models  # noqa: E402, F401
from alembic import command  # noqa: E402
from app.core import mail  # noqa: E402
from app.core.database import Base, engine  # noqa: E402
from app.main import app as api  # noqa: E402
from app.workers.celery_app import celery_app  # noqa: E402

# Tests call delivery directly, so queued jobs must not reach a developer's running worker.
celery_app.conf.update(broker_url="memory://", result_backend="cache+memory://")

ALEMBIC = Path(__file__).resolve().parents[1] / "alembic.ini"
PASSWORD = "correct-horse-battery"
numbers = itertools.count(1)


@pytest.fixture(scope="session", autouse=True)
def schema() -> None:
    command.upgrade(Config(str(ALEMBIC)), "head")


@pytest.fixture(autouse=True)
def clean_database(schema):
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    with engine.begin() as connection:
        connection.execute(text(f"TRUNCATE {tables} CASCADE"))
    mail.captured.clear()
    yield


@pytest.fixture
def client() -> TestClient:
    return TestClient(api, raise_server_exceptions=False)


@dataclass
class Account:
    client: TestClient
    email: str
    tokens: dict

    @property
    def headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.tokens['access_token']}"}

    @property
    def user(self) -> dict:
        return self.tokens["user"]

    def request(self, method: str, path: str, **kwargs):
        return self.client.request(method, f"/api/v1{path}", headers=self.headers, **kwargs)

    def get(self, path, **kw):
        return self.request("GET", path, **kw)

    def post(self, path, **kw):
        return self.request("POST", path, **kw)

    def put(self, path, **kw):
        return self.request("PUT", path, **kw)

    def patch(self, path, **kw):
        return self.request("PATCH", path, **kw)

    def delete(self, path, **kw):
        return self.request("DELETE", path, **kw)

    def role_id(self, name: str) -> str:
        return next(r["id"] for r in self.get("/roles").json() if r["name"] == name)

    def invite(self, role: str) -> "Account":
        """Invite a colleague and accept through the emailed link."""
        email = f"member{next(numbers)}@example.com"
        response = self.post("/invitations", json={"email": email, "role_id": self.role_id(role)})
        assert response.status_code == 201, response.text
        accepted = self.client.post(
            "/api/v1/auth/invitations/accept",
            json={"token": emailed_token(), "name": role, "password": PASSWORD, "client": "mobile"},
        )
        assert accepted.status_code == 201, accepted.text
        return Account(self.client, email, accepted.json())


def emailed_token() -> str:
    return re.search(r"#(\S+)", mail.captured[-1].get_content()).group(1)


@pytest.fixture
def make_company(client):
    def make(name: str = "Acme Traders") -> Account:
        email = f"owner{next(numbers)}@example.com"
        response = client.post(
            "/api/v1/auth/register",
            json={
                "company_name": name,
                "name": "Owner",
                "email": email,
                "password": PASSWORD,
                "client": "mobile",
            },
        )
        assert response.status_code == 201, response.text
        return Account(client, email, response.json())

    return make


@pytest.fixture
def owner(make_company) -> Account:
    return make_company()
