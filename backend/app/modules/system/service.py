"""Checks that the services the API depends on are reachable."""

import logging

from redis import Redis
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.core.database import engine

logger = logging.getLogger("flowdocs")


def database_ready() -> bool:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True
    except SQLAlchemyError:
        logger.warning("Database is not reachable", exc_info=True)
        return False


def queue_ready() -> bool:
    try:
        with Redis.from_url(
            get_settings().redis_url, socket_connect_timeout=2, socket_timeout=2
        ) as client:
            return bool(client.ping())
    except RedisError:
        logger.warning("Redis is not reachable", exc_info=True)
        return False
