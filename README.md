# FlowDocs

Business document management and workflow automation: a web app, Android and iOS apps, and one
FastAPI backend on PostgreSQL.

**Status: milestone 1 (foundation).** Companies can sign up, sign in, manage their profile, invite
colleagues, control access with roles and review an activity log. Documents, email, workflows and
payments are not built yet.

Not yet verified: the mobile app on a real device, and delivery through a real mail server.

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
