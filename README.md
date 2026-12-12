# FlowDocs

Business document management and workflow automation: a web app, Android and iOS apps, and one
FastAPI backend on PostgreSQL.

**Status: milestone 7 (commercial layer).** On top of documents, email, automations, payments and
received bills, there is now two-step sign-in, account deletion, company export and closure, CSV
import, plans paid by bank transfer and an operator console. Online card or wallet payment is not
built: it needs a payment provider account.

Not yet verified: the mobile app on a real device, delivery through a public mail server, Gmail and
phone push notifications.

| Folder | Contents |
| --- | --- |
| `backend/` | FastAPI, SQLAlchemy, Alembic, Celery |
| `apps/web/` | React, TypeScript, Vite, Tailwind |
| `apps/mobile/` | React Native and Expo (Android and iOS) |
| `packages/api-client/` | TypeScript client generated from the API |
| `packages/design-tokens/` | Colors and spacing shared by all apps |
| `docs/` | Setup and release guides |

- [Set up and run](docs/setup.md)
- [Store accounts checklist](docs/store-accounts.md)
