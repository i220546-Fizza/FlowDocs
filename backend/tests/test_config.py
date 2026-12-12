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
