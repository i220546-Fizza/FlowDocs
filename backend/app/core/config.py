"""Application settings, read from environment variables (prefix FLOWDOCS_)."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[3] / ".env"
DEV_DATABASE_URL = "postgresql+psycopg://flowdocs:flowdocs@localhost:5432/flowdocs"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="FLOWDOCS_", env_file=ENV_FILE, extra="ignore")

    environment: Literal["local", "test", "staging", "production"] = "local"
    database_url: str = DEV_DATABASE_URL
    redis_url: str = "redis://localhost:6379/0"
    cors_origins: list[str] = ["http://localhost:5173"]
    min_mobile_version: str = "0.1.0"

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
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
