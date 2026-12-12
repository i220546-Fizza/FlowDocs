import { defineConfig } from '@playwright/test';

/** A short check of a running deployment (containers, TLS, security headers). */
export default defineConfig({
  testDir: 'e2e-deploy',
  timeout: 90_000,
  use: {
    baseURL: process.env.DEPLOY_URL ?? 'https://localhost',
    ignoreHTTPSErrors: true,
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
});
