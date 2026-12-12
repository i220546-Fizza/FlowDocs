# Deploying FlowDocs

These files run everything on one Linux server with Docker: the web app and API behind one HTTPS
address, the worker, the scheduler, PostgreSQL and Redis.

CI builds these images and runs the service with a self-signed certificate. It has not yet been run
on a public server with a real domain.

## First installation

1. Point your domain's DNS A record at the server. Open ports 80 and 443 only.
2. `cp deploy/.env.example deploy/.env` and fill in every empty value.
3. `docker compose -f deploy/compose.yml up -d --build`
4. Open `https://your-domain`, create your company, then make yourself the operator:
   `docker compose -f deploy/compose.yml exec api python -m app.cli operator you@example.com`
5. Under My account, turn on two-step sign-in. The operator console needs it.

The API refuses to start if its database user could bypass the separation between companies.

## Updates

Back up first, then `git pull` and `docker compose -f deploy/compose.yml up -d --build`.
Database migrations run before the new API starts. To go back, restore the backup and check out
the earlier version.

## Backups

`deploy/backup.sh /srv/backups` writes the database and uploaded files to a dated folder.
Run it daily (cron) and copy the folders to another machine; a backup on the same disk is lost with
it. Keep a copy of `deploy/.env` somewhere safe and separate: without
`FLOWDOCS_ENCRYPTION_KEY`, stored mail logins and two-step sign-in secrets cannot be read.

`deploy/restore.sh <folder>` replaces all current data with that backup. Practise it on a spare
server before you need it. Backups hold everything, including companies closed since, so delete
old ones on a schedule you can tell your customers.

With one backup a day, up to a day of work can be lost. If that is too much, use a managed
PostgreSQL with point-in-time recovery.

## Watching it

`https://your-domain/api/v1/health/ready` answers 200 when the API can reach the database and the
queue. Point an uptime monitor at it. It does not tell you whether the worker is running; check
`docker compose -f deploy/compose.yml ps` and the worker's log.
