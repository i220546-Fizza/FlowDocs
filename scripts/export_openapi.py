"""Write the API contract that the TypeScript client is generated from."""

import json
import os
import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
# Nothing is connected or signed here, so made-up values are enough to load the application.
os.environ.setdefault("FLOWDOCS_DATABASE_URL", "postgresql+psycopg://localhost/unused")
os.environ.setdefault("FLOWDOCS_SECRET_KEY", secrets.token_hex(32))
os.environ.setdefault("FLOWDOCS_ENCRYPTION_KEY", secrets.token_hex(32))

from app.main import app  # noqa: E402

target = ROOT / "packages" / "api-client" / "openapi.json"
target.write_text(json.dumps(app.openapi(), indent=2) + "\n", encoding="utf-8")
print(f"Wrote {target.relative_to(ROOT)}")
