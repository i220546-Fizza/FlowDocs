import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { OUTBOX } from '../playwright.config';

const PASSWORD = 'correct-horse-battery';
const run = Date.now();

async function emailedPath(to: string) {
  let path: string | undefined;
  await expect
    .poll(() => {
      for (const file of readdirSync(OUTBOX).sort().reverse()) {
        const text = readFileSync(join(OUTBOX, file), 'utf8');
        if (text.startsWith(`To: ${to}\n`)) path = text.match(/https?:\/\/[^/]+(\/\S+)/)?.[1];
        if (path) return path;
      }
    })
    .toBeTruthy();
  return path!;
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

test('a company is set up, a colleague joins, and access follows the role', async ({ page, browser }) => {
  const errors = watchErrors(page);
  const owner = `owner${run}@example.com`;
  const member = `member${run}@example.com`;

  await page.goto('/register');
  await page.getByLabel('Company name').fill('Karachi Traders');
  await page.getByLabel('Your name').fill('Fizza Khan');
  await page.getByLabel('Work email').fill(owner);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Company settings' })).toBeVisible();

  await page.getByLabel('Tax number').fill('1234567-8');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Company settings saved.')).toBeVisible();

  // The session survives a reload through the HttpOnly cookie.
  await page.reload();
  await expect(page.getByLabel('Tax number')).toHaveValue('1234567-8');

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users and roles', exact: true }).click();
  await page.getByRole('button', { name: 'Invite user' }).click();
  await page.getByLabel('Email').fill(member);
  await page.getByLabel('Role').selectOption({ label: 'Employee' });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('cell', { name: member })).toBeVisible();

  const context = await browser.newContext();
  const colleague = await context.newPage();
  const colleagueErrors = watchErrors(colleague);
  await colleague.goto(await emailedPath(member));
  await colleague.getByLabel('Your name').fill('Ali Raza');
  await colleague.getByLabel('Password').fill(PASSWORD);
  await colleague.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(colleague.getByRole('heading', { name: 'Welcome, Ali' })).toBeVisible();
  await expect(colleague.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users and roles', exact: true })).toHaveCount(0);
  await colleague.goto('/settings/users');
  await expect(colleague.getByText('You do not have access to this page')).toBeVisible();

  // Disabling the account ends the colleague's session on their next request.
  await page.reload();
  await page.getByRole('cell', { name: 'Ali Raza' }).click();
  await page.getByLabel('Account is active').uncheck();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('User updated.')).toBeVisible();
  await colleague.reload();
  await expect(colleague.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await page.getByRole('tab', { name: 'roles' }).click();
  await page.getByRole('button', { name: 'New role' }).click();
  await page.getByLabel('Name').fill('Auditor');
  await page.getByLabel('Read the audit log').check();
  await page.getByRole('button', { name: 'Save role' }).click();
  await expect(page.getByRole('cell', { name: 'Auditor' })).toBeVisible();

  await page.getByRole('link', { name: 'Activity log' }).click();
  await expect(page.getByRole('cell', { name: 'role created' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email').fill(owner);
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByRole('status')).toContainText('reset link');
  await page.goto(await emailedPath(owner));
  await page.getByLabel('New password').fill(`${PASSWORD}-2`);
  await page.getByRole('button', { name: 'Change password' }).click();
  // The sign-in link is always there, so wait for the change itself before following it.
  await expect(page.getByRole('status')).toContainText('password has been changed');
  await page.getByRole('link', { name: 'Go to sign in' }).click();
  await page.getByLabel('Email').fill(owner);
  await page.getByLabel('Password').fill(`${PASSWORD}-2`);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, Fizza' })).toBeVisible();

  // Phone width: the menu is a drawer and nothing scrolls sideways.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users and roles', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Ali Raza' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'e2e/.shots/users-phone.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: 'e2e/.shots/users-desktop.png', fullPage: true });
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByText('Finish setting up')).toBeVisible();
  await page.screenshot({ path: 'e2e/.shots/dashboard.png' });

  expect([...errors, ...colleagueErrors]).toEqual([]);
});
