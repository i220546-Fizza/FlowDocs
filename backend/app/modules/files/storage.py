"""Where uploaded bytes live. Local disk today; an object store can replace these functions."""

import uuid
from io import BytesIO
from pathlib import Path

from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

from app.core.config import get_settings

MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_PIXELS = 4000 * 4000


def clean_image(upload: UploadFile) -> bytes:
    """Accepts PNG or JPEG only, judged by content, and re-encodes it as a plain PNG."""
    data = upload.file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "The image must be 2 MB or smaller.")
    try:
        with Image.open(BytesIO(data), formats=["PNG", "JPEG"]) as image:
            if image.width * image.height > MAX_PIXELS:
                raise HTTPException(422, "The image dimensions are too large.")
            image.load()
            image.thumbnail((1200, 1200))
            out = BytesIO()
            image.convert("RGBA").save(out, "PNG")
            return out.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as error:
        raise HTTPException(422, "Upload a PNG or JPEG image.") from error


def _path(key: str) -> Path:
    return Path(get_settings().storage_dir) / key


def write(company_id: uuid.UUID, data: bytes, suffix: str) -> str:
    key = f"{company_id}/{uuid.uuid4().hex}{suffix}"
    path = _path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return key


def read(key: str) -> bytes | None:
    path = _path(key)
    return path.read_bytes() if path.is_file() else None
