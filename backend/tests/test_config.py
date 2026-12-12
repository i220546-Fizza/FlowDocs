import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_production_refuses_development_database():
    with pytest.raises(ValidationError, match="FLOWDOCS_DATABASE_URL"):
        Settings(
            _env_file=None,
            environment="production",
            database_url="postgresql+psycopg://flowdocs:flowdocs@localhost:5432/flowdocs",
        )


def test_production_refuses_wildcard_cors():
    with pytest.raises(ValidationError, match="Wildcard"):
        Settings(
            _env_file=None,
            environment="production",
            database_url="postgresql+psycopg://u:p@db/app",
            cors_origins=["*"],
        )


@pytest.mark.parametrize(
    ("override", "message"),
    [
        ({"secret_key": "short"}, "SECRET_KEY"),
        ({"smtp_host": None}, "SMTP_HOST"),
        ({"public_web_url": "http://app.example.com"}, "PUBLIC_WEB_URL"),
    ],
)
def test_deployment_requires_safe_account_settings(override, message):
    values = {
        "environment": "production",
        "database_url": "postgresql+psycopg://u:p@db/x",
        "cors_origins": ["https://app.example.com"],
        "secret_key": "s" * 48,
        "smtp_host": "smtp.example.com",
        "encryption_key": "e" * 48,
        "public_web_url": "https://app.example.com",
    }
    Settings(_env_file=None, **values)
    with pytest.raises(ValueError, match=message):
        Settings(_env_file=None, **values | override)


def test_a_deployed_server_refuses_a_superuser_database_role(monkeypatch):
    from unittest.mock import MagicMock

    from app.core import database
    from app.core.config import get_settings

    database.check_tenant_isolation()  # local and test: not checked
    monkeypatch.setattr(get_settings(), "environment", "production")
    database.check_tenant_isolation()  # the test role is an ordinary one

    unsafe = MagicMock()
    unsafe.connect.return_value.__enter__.return_value.execute.return_value.one.return_value = (
        True,
        False,
    )
    monkeypatch.setattr(database, "engine", unsafe)
    with pytest.raises(RuntimeError, match="row-level security"):
        database.check_tenant_isolation()
