# FlowDocs

Business document management and workflow automation: a web app, Android and iOS apps, and one
FastAPI backend on PostgreSQL.

**Status: milestone 8 (release preparation).** The planned features are built except online
payments. Deployment files, backup and restore scripts and a [release checklist](docs/release-checklist.md)
are included; see [deploying](docs/deploy.md). It has not been run on a public server or tried on a
real phone.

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
- [Deploying](docs/deploy.md)
- [Before selling](docs/release-checklist.md)
