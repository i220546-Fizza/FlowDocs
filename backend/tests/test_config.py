import pytest
from pydantic import ValidationError

from app.core.config import Settings

KEYS = {"secret_key": "s" * 48, "encryption_key": "e" * 48}


@pytest.mark.parametrize("missing", ["database_url", "secret_key", "encryption_key"])
def test_the_server_will_not_start_without_its_secrets(monkeypatch, missing):
    for name in ("database_url", "secret_key", "encryption_key"):
        monkeypatch.delenv(f"FLOWDOCS_{name.upper()}", raising=False)
    values = {"database_url": "postgresql+psycopg://db/app", **KEYS}
    Settings(_env_file=None, **values)
    del values[missing]
    with pytest.raises(ValidationError, match=missing):
        Settings(_env_file=None, **values)


def test_production_refuses_wildcard_cors():
    with pytest.raises(ValidationError, match="Wildcard"):
        Settings(
            _env_file=None,
            environment="production",
            database_url="postgresql+psycopg://u:p@db/app",
            cors_origins=["*"],
            **KEYS,
        )


@pytest.mark.parametrize(
    ("override", "message"),
    [
        ({"secret_key": "short"}, "secret_key"),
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
