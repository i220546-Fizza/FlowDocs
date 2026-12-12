import os

# Tests use their own database and never read a developer's production values.
os.environ["FLOWDOCS_ENVIRONMENT"] = "test"
os.environ["FLOWDOCS_DATABASE_URL"] = os.environ.get(
    "FLOWDOCS_TEST_DATABASE_URL",
    "postgresql+psycopg://flowdocs:flowdocs@localhost:5432/flowdocs_test",
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture
def client() -> TestClient:
    return TestClient(app, raise_server_exceptions=False)
