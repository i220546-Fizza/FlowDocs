"""Fails when a tracked file looks as if it holds a secret. A safety net, not a guarantee."""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FORBIDDEN_FILE = re.compile(
    r"(^|/)(\.env(\..+)?|google-services\.json|GoogleService-Info\.plist)$"
    r"|\.(pem|p8|p12|jks|keystore|mobileprovision|rdb|dump)$"
)
PATTERNS = {
    "private key": r"-----BEGIN [A-Z ]*PRIVATE KEY",
    "AWS access key": r"AKIA[0-9A-Z]{16}",
    "Google API key": r"AIza[0-9A-Za-z_-]{35}",
    "Google OAuth secret": r"GOCSPX-[0-9A-Za-z_-]{20,}",
    "GitHub token": r"gh[pousr]_[0-9A-Za-z]{36}|github_pat_[0-9A-Za-z_]{40,}",
    "API secret key": r"sk[-_](live[-_]|ant-)[0-9A-Za-z_-]{20,}",
    "Slack token": r"xox[abp]-[0-9A-Za-z-]{20,}",
    "password in a connection address": r"://[^/\s:@'\"]+:[^/\s@'\"$<{]+@",
}
# Made-up addresses that tests use to check how settings are validated.
ALLOWED = {"backend/tests/test_config.py"}


def problems() -> list[str]:
    listed = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True, text=True
    )
    found = []
    for name in filter(None, listed.stdout.split("\0")):
        if FORBIDDEN_FILE.search(name) and not name.endswith(".env.example"):
            found.append(f"{name}: this kind of file must not be committed")
            continue
        path = ROOT / name
        if name in ALLOWED or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for label, pattern in PATTERNS.items():
            for match in re.finditer(pattern, text):
                line = text.count("\n", 0, match.start()) + 1
                found.append(f"{name}:{line}: looks like a {label}")
    return found


if __name__ == "__main__":
    found = problems()
    # The matching text is never printed, so a real secret does not end up in a build log.
    print("\n".join(found) or "No secrets found in tracked files.")
    sys.exit(1 if found else 0)
