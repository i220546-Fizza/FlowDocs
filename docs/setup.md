# Set up and run

## Requirements

- Python 3.12 or newer
- Node 22.13 or newer, with pnpm 10 (`corepack enable`)
- PostgreSQL 16 and Redis 7. On Windows, run Redis through WSL or Docker, and run the Celery
  worker inside WSL (Celery does not support native Windows).

## First run

```bash
python scripts/setup_env.py      # writes .env with new secrets and prints three psql commands
# run the three commands it printed

python -m venv backend/.venv
source backend/.venv/bin/activate        # Windows: backend\.venv\Scripts\activate
pip install -c backend/requirements.lock -e "backend[dev]"
pnpm install
(cd backend && alembic upgrade head)
```

If `psql` is not available, run `python scripts/create_database.py` instead of the three commands,
once the backend packages are installed.

The server will not start without a database address and two keys of at least 32 characters.
None are built into the code.

The API must connect as an ordinary database role, like the one above. PostgreSQL does not apply
row-level security to superusers, so connecting as `postgres` would remove company isolation.

## Run

| What | Command |
| --- | --- |
| API | `cd backend && uvicorn app.main:app --reload --host 0.0.0.0` |
| Worker | `cd backend && celery -A app.workers.celery_app worker --loglevel=info` |
| Scheduler | `cd backend && celery -A app.workers.celery_app beat --loglevel=info` (retries, push and automations) |
| Web | `pnpm dev:web`, then open http://localhost:5173 |
| Mobile | `pnpm dev:mobile` |

API documentation is at http://localhost:8000/api/v1/docs.

## First account

Open http://localhost:5173/register. The person who creates a company is its Company Admin.

Without `FLOWDOCS_SMTP_HOST`, invitation and password reset emails are not sent. Their links are
printed in the API log. Staging and production refuse to start without SMTP, a new
`FLOWDOCS_SECRET_KEY` and an https `FLOWDOCS_PUBLIC_WEB_URL`.

In production, serve the web app and the API from the same site (for example `app.example.com`
and `api.example.com`) so the sign-in cookie works, and run Uvicorn with `--proxy-headers` behind a
trusted proxy so rate limits see real client addresses.

## Phone testing

1. Create `apps/mobile/.env.local` with `EXPO_PUBLIC_API_URL=http://<your computer's IP>:8000`.
2. Connect the phone and computer to the same Wi-Fi.
3. Run `pnpm dev:mobile` and open the project in Expo Go, or in a development build if Expo Go
   does not support this SDK version on your phone.

`--host 0.0.0.0` exposes the development API to your local network. Use it only on a trusted one.

## Checks

```bash
pnpm generate     # after any API or design token change (backend venv must be active)
pnpm typecheck && pnpm test && pnpm build
cd backend && ruff check . && pytest
pnpm --filter @flowdocs/web e2e   # browser test; uses the local database, API and web ports
```

Run `pnpm --filter @flowdocs/web exec playwright install chromium` once before the browser test.

## Documents and uploads

Uploaded logos and signatures are stored in `var/files/`. Deployments must set
`FLOWDOCS_STORAGE_DIR` to persistent, backed-up storage and `FLOWDOCS_PUBLIC_API_URL` to the
public https address of the API, which PDF links use. For phone testing set it to
`http://<your computer's IP>:8000`.

PDFs use the built-in Helvetica font, so text in Urdu, Arabic and other non-Latin scripts does not
print yet.

## Email

A company sets its sending mailbox under Email, Sending account. "Send test email" checks it at once.

For Gmail over SMTP, choose "Fill in Gmail settings", use the full Gmail address as the From address
and username, and use an App Password (Google Account, Security, 2-Step Verification, App
passwords), not the normal password.

By default, approving an invoice emails its PDF to the customer, and a quotation is emailed when
someone chooses "Send quotation". Both, and whether approval is required, are set on the same page.
"Sent" means the mail server accepted the message; it does not prove that it reached the inbox.

The worker normally delivers, and the scheduler retries temporary failures. If Redis cannot be
reached, the API sends the email itself, once, and shows the result; there are no automatic retries.
If Redis is running but the worker is not, emails stay at "Waiting".

Gmail needs a Google Cloud OAuth web client with the redirect address
`<FLOWDOCS_PUBLIC_API_URL>/api/v1/email/google/callback` and the `gmail.send` scope. Google must
verify the app before people outside your test users can connect. This has not been tried against a
real Google account.

## Reading received documents

The worker needs Tesseract for photos and scanned PDFs (`apt-get install tesseract-ocr`, or
`brew install tesseract` on a Mac). PDFs that already contain text do not need it. Only English
text recognition is set up. Nothing is sent to an outside service.

To receive documents by email, create a token under Email, Sending account, and have your mail
provider POST each raw message (MIME) to `/api/v1/inbound` with the header
`X-FlowDocs-Inbound-Token`. This has not been tried with a real provider.

## Operating FlowDocs as a service

Make yourself an operator on the server, then sign in on the web:

```bash
cd backend && python -m app.cli operator you@example.com
```

In staging and production an operator must also turn on two-step sign-in. In the console you add
plans and prices, write the bank details customers pay to, confirm payments and suspend accounts.

| Variable | Default | Meaning |
| --- | --- | --- |
| `FLOWDOCS_BILLING_ENABLED` | `false` | When off, no account is limited or locked. |
| `FLOWDOCS_TRIAL_DAYS` | `14` | Free period counted from sign-up. |
| `FLOWDOCS_CLOSE_GRACE_DAYS` | `30` | Days before a closed company's data is deleted. |

Before switching billing on, note that companies older than the trial period with no paid time
become read-only at once. Set their "paid until" first if they should not.

The scheduler (`celery beat`) must be running for closed companies to be deleted.
