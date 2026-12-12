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
