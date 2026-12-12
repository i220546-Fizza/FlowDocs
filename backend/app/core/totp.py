"""Time-based one-time codes (RFC 6238), as authenticator apps produce them."""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

PERIOD = 30
DIGITS = 6


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode()


def code_at(secret: str, step: int) -> str:
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10**DIGITS).zfill(DIGITS)


def current_step() -> int:
    return int(time.time()) // PERIOD


def verify(secret: str, code: str, after_step: int = 0) -> int | None:
    """The time step the code belongs to, or None. A step already used is refused."""
    now = current_step()
    for step in (now - 1, now, now + 1):
        if step > after_step and hmac.compare_digest(code_at(secret, step), code):
            return step
    return None


def uri(secret: str, account: str) -> str:
    return f"otpauth://totp/FlowDocs:{quote(account)}?secret={secret}&issuer=FlowDocs"
