# FlowDocs

Business document management and workflow automation: a web app, Android and iOS apps, and one
FastAPI backend on PostgreSQL.

**Status: milestone 5 (payments and analytics).** Companies can manage users, customers, vendors and
documents, route them for approval, email them as PDFs, automate approvals, reminders and
follow-ups, record payments and see a dashboard and reports. Document scanning is not built yet.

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
