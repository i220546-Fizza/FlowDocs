import { expect, test } from '@playwright/test';

import { emailedPath } from './mail';

const PASSWORD = 'correct-horse-battery';
const run = Date.now();

test('an employee submits, the owner approves and the invoice is emailed', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const owner = `boss${run}@example.com`;
  const member = `clerk${run}@example.com`;

  await page.goto('/register');
  await page.getByLabel('Company name').fill('Multan Textiles');
  await page.getByLabel('Your name').fill('Hina Malik');
  await page.getByLabel('Work email').fill(owner);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Company settings' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Bright Foods');
  await page.getByLabel('Email', { exact: true }).fill('accounts@bright.example');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Bright Foods' })).toBeVisible();

  await page.getByRole('link', { name: 'Email', exact: true }).click();
  await page.getByRole('tab', { name: 'Sending account' }).click();
  await page.getByLabel('From address').fill('billing@multan.example');
  await page.getByLabel('Server').fill('127.0.0.1');
  await page.getByLabel('Port').fill('8026');
  await page.getByLabel('Security').selectOption('none');
  await page.getByRole('button', { name: 'Save account' }).click();
  await expect(page.getByText('Sending through 127.0.0.1')).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Users and roles', exact: true }).click();
  await page.getByRole('button', { name: 'Invite user' }).click();
  await page.getByLabel('Email').fill(member);
  await page.getByLabel('Role').selectOption({ label: 'Employee' });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('cell', { name: member })).toBeVisible();

  const path = await emailedPath(member);
  const context = await browser.newContext();
  const clerk = await context.newPage();
  clerk.on('pageerror', (error) => errors.push(error.message));
  await clerk.goto(path);
  await clerk.getByLabel('Your name').fill('Usman');
  await clerk.getByLabel('Password').fill(PASSWORD);
  await clerk.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(clerk.getByRole('heading', { name: 'Welcome, Usman' })).toBeVisible();

  await clerk.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Invoices', exact: true }).click();
  await clerk.getByRole('button', { name: 'New invoice' }).click();
  await clerk.getByLabel('Customer').selectOption({ label: 'Bright Foods' });
  await clerk.getByLabel('Item 1 description').fill('Cotton rolls');
  await clerk.getByLabel('Item 1 unit price').fill('900');
  await clerk.getByRole('button', { name: 'Save draft' }).click();
  await expect(clerk.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await clerk.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(clerk.getByText('Pending approval')).toBeVisible();

  await page.reload();
  await page.getByRole('link', { name: /Notifications, 1 unread/ }).click();
  await page.getByRole('button', { name: /Approval needed: Invoice/ }).click();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('heading', { name: /Invoice INV-\d{4}-0001/ })).toBeVisible();

  // Approving emailed it; the real worker hands the message to the local mail server.
  await expect(page.getByText('Accepted by mail server')).toBeVisible({ timeout: 20_000 });

  // A quotation is only sent when somebody chooses to.
  await page.goto('/quotations/new');
  await page.getByLabel('Customer').selectOption({ label: 'Bright Foods' });
  await page.getByLabel('Item 1 description').fill('Sample rolls');
  await page.getByLabel('Item 1 unit price').fill('100');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('This has not been emailed.')).toBeVisible();
  await page.getByRole('button', { name: 'Send quotation' }).click();
  await expect(page.getByText('Accepted by mail server')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Email', exact: true }).click();
  // The real worker hands the message to the local mail server.
  await expect(page.getByRole('cell', { name: 'Accepted by mail server' })).toHaveCount(2);
  await page.screenshot({ path: 'e2e/.shots/email-log.png' });

  await clerk.getByRole('link', { name: /Notifications/ }).click();
  await expect(clerk.getByRole('button', { name: /approved/ })).toBeVisible();
  expect(errors).toEqual([]);
});
