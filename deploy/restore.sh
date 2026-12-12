#!/bin/bash
# Replaces ALL current data with a backup: deploy/restore.sh /path/to/backups/20260101T000000Z
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
from=${1:?give the backup folder}
compose=(docker compose -f "$here/compose.yml")
test -s "$from/database.dump" && test -s "$from/files.tar"
"${compose[@]}" stop api worker scheduler
"${compose[@]}" exec -T db pg_restore -U postgres --clean --if-exists --exit-on-error \
  -d flowdocs < "$from/database.dump"
"${compose[@]}" run --rm -T --no-deps api \
  sh -c 'find /data/files -mindepth 1 -delete && tar -C /data/files -xf -' < "$from/files.tar"
"${compose[@]}" up -d api worker scheduler
