"""Gets text out of a PDF or photo on this server. Nothing is sent to an outside service."""

import io
import subprocess
import tempfile
from pathlib import Path

import pypdfium2 as pdfium
from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 40_000_000
MAX_PAGES = 10
TYPES = {"application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg"}


class Unreadable(Exception):
    pass


def check_upload(data: bytes) -> str:
    """The content type, judged by the bytes and never by the file name."""
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "The file must be 10 MB or smaller.")
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    try:
        with Image.open(io.BytesIO(data), formats=["PNG", "JPEG"]) as image:
            if image.width * image.height > MAX_PIXELS:
                raise HTTPException(422, "The image dimensions are too large.")
            image.verify()
            return Image.MIME[image.format]
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as error:
        raise HTTPException(422, "Upload a PDF, PNG or JPEG file.") from error


def _ocr(image: Image.Image) -> str:
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "page.png"
        image.save(path)
        try:
            done = subprocess.run(  # noqa: S603
                ["tesseract", str(path), "stdout", "--psm", "3"],  # noqa: S607
                capture_output=True,
                timeout=90,
                check=True,
            )
        except FileNotFoundError as error:
            raise Unreadable("Text recognition is not installed on the server.") from error
        except (subprocess.SubprocessError, OSError) as error:
            raise Unreadable("The text could not be recognised.") from error
    return done.stdout.decode("utf-8", "replace")


def read_text(data: bytes, content_type: str) -> str:
    if content_type != "application/pdf":
        with Image.open(io.BytesIO(data), formats=["PNG", "JPEG"]) as image:
            # Phone photos are often stored sideways with a note saying which way is up.
            return _ocr(ImageOps.exif_transpose(image).convert("L"))
    try:
        pdf = pdfium.PdfDocument(data)
    except pdfium.PdfiumError as error:
        raise Unreadable("The PDF is damaged or password protected.") from error
    try:
        pages = [pdf[i] for i in range(min(len(pdf), MAX_PAGES))]
        text = "\n".join(p.get_textpage().get_text_bounded() for p in pages)
        if len(text.strip()) >= 20:
            return text
        # A scan: there is no text inside, only a picture of it.
        return "\n".join(_ocr(render(p)) for p in pages)
    finally:
        pdf.close()


def render(page) -> Image.Image:
    width, height = page.get_size()
    scale = min(200 / 72, (MAX_PIXELS / max(width * height, 1)) ** 0.5)
    return page.render(scale=scale, grayscale=True).to_pil()
