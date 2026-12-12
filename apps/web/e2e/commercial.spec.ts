import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import path from 'node:path';

import { expect, test } from '@playwright/test';

const password = 'correct-horse-battery';

/** What an authenticator app would show for this key. */
function totp(secret: string, offset = 0): string {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const digest = createHmac('sha1', key).update(counter).digest();
  const at = digest[digest.length - 1]! & 0x0f;
  return String((digest.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('import, two-step sign-in, a payment confirmed by the operator', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const email = `op${Date.now()}@example.com`;
  const reference = `TXN-${Date.now()}`;
  await page.goto('/register');
  await page.getByLabel('Company name').fill('Operator Traders');
  await page.getByLabel('Your name').fill('Owner');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Company settings' })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main' });

  await nav.getByRole('link', { name: 'Customers' }).click();
  await page.getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('CSV file').setInputFiles({ name: 'c.csv', mimeType: 'text/csv', buffer: Buffer.from('name,city\nImported Stores,Lahore\n') });
  await expect(page.getByRole('status')).toContainText('1 ready to add');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Imported Stores' })).toBeVisible();

  // Operators are made on the server, never through the web.
  const backend = path.resolve(process.cwd(), '../../backend');
  execFileSync('python', ['-m', 'app.cli', 'operator', email], { cwd: backend });
  await page.reload();
  await nav.getByRole('link', { name: 'Operator console' }).click();
  await page.getByLabel('Plan name').fill(`Plan ${Date.now()}`);
  await page.getByLabel('Price').fill('1500');
  await page.getByRole('button', { name: 'Add plan' }).click();
  await expect(page.getByText('Plan added.')).toBeVisible();

  await nav.getByRole('link', { name: 'Subscription' }).click();
  await page.getByLabel('Bank transaction reference').fill(reference);
  await page.getByRole('button', { name: 'I have paid' }).click();
  await expect(page.getByRole('button', { name: 'Waiting to be checked' })).toBeDisabled();
  await nav.getByRole('link', { name: 'Operator console' }).click();
  await page.getByRole('row', { name: new RegExp(reference) }).getByRole('button', { name: 'Money received' }).click();
  await expect(page.getByText('Recorded.')).toBeVisible();
  await page.screenshot({ path: 'e2e/.shots/platform.png', fullPage: true });

  await nav.getByRole('link', { name: 'My account' }).click();
  await page.getByRole('button', { name: 'Set up' }).locator('xpath=..').getByLabel('Your password').fill(password);
  await page.getByRole('button', { name: 'Set up' }).click();
  const secret = (await page.getByTestId('mfa-secret').textContent())!;
  await page.getByLabel('Code from the app').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByRole('list', { name: 'Recovery codes' })).toBeVisible();

  await page.getByRole('banner').getByRole('button', { name: 'Sign out' }).click();
  // Wait for the sign-in page: the account page also has fields labelled with "email".
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Sign-in code').fill(totp(secret, 1));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(nav.getByRole('link', { name: 'My account' })).toBeVisible();
  expect(errors).toEqual([]);
});
