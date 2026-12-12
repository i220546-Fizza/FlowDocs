"""Encrypts credentials before they are stored."""

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


def _box() -> Fernet:
    key = hashlib.sha256(get_settings().encryption_key.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def seal(value: str) -> str:
    return _box().encrypt(value.encode()).decode()


def open_sealed(value: str) -> str | None:
    try:
        return _box().decrypt(value.encode()).decode()
    except InvalidToken:
        return None
