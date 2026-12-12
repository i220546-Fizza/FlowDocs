"""Application settings, read from environment variables (prefix FLOWDOCS_)."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[3] / ".env"
DEV_DATABASE_URL = "postgresql+psycopg://flowdocs:flowdocs@localhost:5432/flowdocs"
DEV_ENCRYPTION_KEY = "local-development-only-encryption-key"  # noqa: S105
DEV_SECRET_KEY = "local-development-only-secret-not-for-deployment"  # noqa: S105


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="FLOWDOCS_", env_file=ENV_FILE, extra="ignore")

    environment: Literal["local", "test", "staging", "production"] = "local"
    database_url: str = DEV_DATABASE_URL
    redis_url: str = "redis://localhost:6379/0"
    cors_origins: list[str] = ["http://localhost:5173"]
    min_mobile_version: str = "0.1.0"
    secret_key: str = DEV_SECRET_KEY
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    public_web_url: str = "http://localhost:5173"
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    billing_enabled: bool = False
    """Off until the operator has set up plans. When off, nothing is limited or locked."""
    trial_days: int = 14
    close_grace_days: int = 30
    mail_from: str = "FlowDocs <no-reply@localhost>"
    rate_limit_enabled: bool = True
    storage_dir: str = str(Path(__file__).resolve().parents[3] / "var" / "files")
    """Uploaded files. Deployments must point this at persistent, backed-up storage."""
    public_api_url: str = "http://localhost:8000"
    mail_outbox_dir: str | None = None
    encryption_key: str = DEV_ENCRYPTION_KEY
    """Encrypts stored mail passwords and tokens. Changing it disconnects email accounts."""
    google_client_id: str | None = None
    google_client_secret: str | None = None
    """Local and test only: unsent emails are written here."""

    @property
    def is_deployed(self) -> bool:
        return self.environment in ("staging", "production")

    @model_validator(mode="after")
    def refuse_unsafe_deployment(self) -> "Settings":
        if not self.is_deployed:
            return self
        if self.database_url == DEV_DATABASE_URL:
            raise ValueError("FLOWDOCS_DATABASE_URL must be set outside local development")
        if "*" in self.cors_origins:
            raise ValueError("Wildcard CORS origins are not allowed outside local development")
        if self.secret_key == DEV_SECRET_KEY or len(self.secret_key) < 32:
            raise ValueError("FLOWDOCS_SECRET_KEY must be a new value of at least 32 characters")
        if self.encryption_key == DEV_ENCRYPTION_KEY or len(self.encryption_key) < 32:
            raise ValueError(
                "FLOWDOCS_ENCRYPTION_KEY must be a new value of at least 32 characters"
            )
        if not self.smtp_host:
            raise ValueError("FLOWDOCS_SMTP_HOST is required to send invitations and reset links")
        if not self.public_web_url.startswith("https://"):
            raise ValueError("FLOWDOCS_PUBLIC_WEB_URL must use https")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
