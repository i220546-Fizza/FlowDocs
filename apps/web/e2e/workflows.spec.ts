import { expect, test } from '@playwright/test';

import { emailedPath } from './mail';

const password = 'correct-horse-battery';

test('an automation built in the browser asks for approval of a large invoice', async ({ page, browser }) => {
  const stamp = Date.now();
  await page.goto('/register');
  await page.getByLabel('Company name').fill('Auto Traders');
  await page.getByLabel('Your name').fill('Owner');
  await page.getByLabel('Work email').fill(`auto${stamp}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Company settings' })).toBeVisible();

  await page.goto('/workflows');
  await expect(page.getByText('No automations yet')).toBeVisible();
  await page.getByRole('button', { name: 'Use this' }).first().click();
  await expect(page.getByLabel('Name')).toHaveValue('Large invoices need approval');
  await page.getByLabel('Value').fill('1000');
  await page.getByRole('button', { name: 'Save automation' }).click();
  const toggle = page.getByRole('switch', { name: 'Large invoices need approval enabled' });
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.screenshot({ path: 'e2e/.shots/automations.png', fullPage: true });
  await page.getByRole('link', { name: 'Large invoices need approval' }).click();
  await expect(page.getByRole('heading', { name: 'Edit automation' })).toBeVisible();
  await page.screenshot({ path: 'e2e/.shots/builder.png', fullPage: true });

  await page.goto('/settings/users');
  await page.getByRole('button', { name: 'Invite user' }).click();
  await page.getByLabel('Email').fill(`boss${stamp}@example.com`);
  await page.getByLabel('Role').selectOption({ label: 'Manager' });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('cell', { name: `boss${stamp}@example.com` })).toBeVisible();
  const boss = await (await browser.newContext()).newPage();
  await boss.goto(await emailedPath(`boss${stamp}@example.com`));
  await boss.getByLabel('Your name').fill('Boss');
  await boss.getByLabel('Password').fill(password);
  await boss.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(boss.getByRole('heading', { name: 'Welcome, Boss' })).toBeVisible();

  await page.goto('/customers');
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Bright Foods');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Bright Foods' })).toBeVisible();

  await page.goto('/invoices/new');
  await page.getByLabel('Customer').selectOption({ label: 'Bright Foods' });
  await page.getByLabel('Item 1 description').fill('Consulting');
  await page.getByLabel('Item 1 unit price').fill('5000');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible();

  await page.goto('/workflows?tab=runs');
  await expect(page.getByText('Sent to 1 approver(s).')).toBeVisible({ timeout: 45_000 });
  await page.screenshot({ path: 'e2e/.shots/runs.png', fullPage: true });
});
