"""Fixed-window rate limits kept in Redis."""

import logging

from fastapi import HTTPException, Request
from redis import Redis
from redis.exceptions import RedisError

from app.core.config import get_settings

logger = logging.getLogger("flowdocs")


def check(key: str, limit: int, window_seconds: int) -> None:
    settings = get_settings()
    if not settings.rate_limit_enabled:
        return
    try:
        with Redis.from_url(settings.redis_url, socket_timeout=2) as client:
            pipe = client.pipeline()
            pipe.set(f"rl:{key}", 0, ex=window_seconds, nx=True)
            pipe.incr(f"rl:{key}")
            count = pipe.execute()[1]
    except RedisError:
        # Account lockout in the database still protects sign-in while Redis is down.
        logger.warning("Rate limiting skipped: Redis is not reachable", exc_info=True)
        return
    if count > limit:
        raise HTTPException(
            429,
            "Too many attempts. Please wait and try again.",
            headers={"Retry-After": str(window_seconds)},
        )


def limit(name: str, times: int, seconds: int):
    """Dependency that limits one route per client address."""

    def dependency(request: Request) -> None:
        host = request.client.host if request.client else "unknown"
        check(f"{name}:{host}", times, seconds)

    return dependency
