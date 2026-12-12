"""Creates a local .env with freshly generated secrets. Nothing it writes is committed."""

import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
target = ROOT / ".env"
if target.exists():
    sys.exit(".env already exists; it was left as it is.")

password = secrets.token_hex(16)
text = (ROOT / ".env.example").read_text(encoding="utf-8")
# The last two sections belong to the web and phone apps.
text = text.split("\n# Web: copy to")[0] + "\n"
text = text.replace("<password>", password)
for name in ("FLOWDOCS_SECRET_KEY", "FLOWDOCS_ENCRYPTION_KEY"):
    text = text.replace(f"{name}=\n", f"{name}={secrets.token_hex(32)}\n")
target.touch(mode=0o600)
target.write_text(text, encoding="utf-8")
print("Wrote .env. Now create the database role and databases with:\n")
print(f"  psql -U postgres -c \"CREATE ROLE flowdocs LOGIN PASSWORD '{password}'\"")
print('  psql -U postgres -c "CREATE DATABASE flowdocs OWNER flowdocs"')
print('  psql -U postgres -c "CREATE DATABASE flowdocs_test OWNER flowdocs"')
