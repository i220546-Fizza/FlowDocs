import { expect, test } from '@playwright/test';

const password = 'correct-horse-battery';

test('a part payment shows on the invoice, the dashboard and the reports', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/register');
  await page.getByLabel('Company name').fill('Payment Traders');
  await page.getByLabel('Your name').fill('Owner');
  await page.getByLabel('Work email').fill(`pay${Date.now()}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Company settings' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Bright Foods');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.goto('/invoices/new');
  await page.getByLabel('Customer').selectOption({ label: 'Bright Foods' });
  await page.getByLabel('Item 1 description').fill('Consulting');
  await page.getByLabel('Item 1 unit price').fill('5000');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('button', { name: 'Approve' }).click();

  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByLabel(/Amount for INV/).fill('2000');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText('Partly paid')).toBeVisible();
  await expect(page.getByText('PKR 3,000.00')).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Monthly revenue (PKR)' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Collected this month PKR 2,000.00' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Outstanding (PKR) PKR 3,000.00' })).toBeVisible();
  await page.waitForTimeout(1500); // let the chart finish drawing before the picture
  await page.screenshot({ path: 'e2e/.shots/dashboard.png', fullPage: true });

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'PKR 3,000.00' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Outstanding (CSV)' }).click();
  expect((await download).suggestedFilename()).toBe('receivables.csv');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Payment status' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'e2e/.shots/dashboard-phone.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});
