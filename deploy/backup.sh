#!/bin/bash
# Writes the database and the uploaded files to a new folder: deploy/backup.sh /path/to/backups
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out="${1:?give the folder to write backups to}/$(date -u +%Y%m%dT%H%M%SZ)"
compose=(docker compose -f "$here/compose.yml")
umask 077
mkdir -p "$out"
# The database superuser is used because row-level security hides rows from everyone else.
"${compose[@]}" exec -T db pg_dump -U postgres -Fc flowdocs > "$out/database.dump"
"${compose[@]}" exec -T api tar -C /data/files -cf - . > "$out/files.tar"
echo "$out"
