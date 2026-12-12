"""Creates the local database user and databases named in .env. For your own computer only.

Does the same as the psql commands that setup_env.py prints, without needing psql.
"""

import getpass
import re
import sys
from pathlib import Path

import psycopg
from psycopg import sql

env = Path(__file__).resolve().parents[1] / ".env"
if not env.exists():
    sys.exit("No .env file yet. Run: python scripts/setup_env.py")
found = re.search(r"//flowdocs:([^@\s]+)@", env.read_text(encoding="utf-8"))
if not found:
    sys.exit("FLOWDOCS_DATABASE_URL in .env has no password for the flowdocs user.")

admin = getpass.getpass("Password of the postgres user (nothing shows while you type): ")
try:
    with psycopg.connect(
        host="localhost", user="postgres", password=admin, dbname="postgres", autocommit=True
    ) as db:
        exists = db.execute("select 1 from pg_roles where rolname = 'flowdocs'").fetchone()
        verb = "alter" if exists else "create"
        statement = sql.SQL(verb + " role flowdocs login password {}")
        db.execute(statement.format(sql.Literal(found[1])))
        for name in ("flowdocs", "flowdocs_test"):
            if not db.execute("select 1 from pg_database where datname = %s", (name,)).fetchone():
                create = sql.SQL("create database {} owner flowdocs")
                db.execute(create.format(sql.Identifier(name)))
except psycopg.OperationalError as error:
    sys.exit(f"Could not connect to PostgreSQL:\n{error}")
print("Database ready")
