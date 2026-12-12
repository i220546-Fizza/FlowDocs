import { fileURLToPath } from 'node:url';

import { defineConfig } from '@playwright/test';

/** Drives the real web app against the real API and database. */
const backend = fileURLToPath(new URL('../../backend', import.meta.url));
export const OUTBOX = fileURLToPath(new URL('./.outbox', import.meta.url));
const executablePath = process.env.CHROMIUM_PATH;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: [
    {
      command: 'alembic upgrade head && uvicorn app.main:app --port 8000',
      cwd: backend,
      url: 'http://localhost:8000/api/v1/health/ready',
      reuseExistingServer: false,
      env: {
        FLOWDOCS_ENVIRONMENT: 'local',
        FLOWDOCS_RATE_LIMIT_ENABLED: 'false',
        FLOWDOCS_SMTP_HOST: '',
        FLOWDOCS_MAIL_OUTBOX_DIR: OUTBOX,
      },
    },
    { command: 'pnpm dev', url: 'http://localhost:5173', reuseExistingServer: false },
    // A local mail server that accepts and discards, and the worker that delivers to it.
    { command: 'python -m aiosmtpd -n -l 127.0.0.1:8026', cwd: backend, port: 8026 },
    {
      command: 'celery -A app.workers.celery_app worker --loglevel=info --concurrency=1',
      cwd: backend,
      env: { FLOWDOCS_ENVIRONMENT: 'local' },
      wait: { stdout: /ready\./, stderr: /ready\./ },
      stderr: 'pipe',
      stdout: 'pipe',
    },
  ],
});
