#!/bin/bash
# Runs once, when the database is first created. The application must not be a superuser:
# row-level security, which keeps companies apart, does not apply to superusers.
set -euo pipefail
psql -v ON_ERROR_STOP=1 -U postgres -v pw="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE flowdocs LOGIN PASSWORD :'pw';
CREATE DATABASE flowdocs OWNER flowdocs;
SQL
