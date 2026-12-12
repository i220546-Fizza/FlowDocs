import { expect, test } from '@playwright/test';

const PASSWORD = 'correct-horse-battery';
// A 1x1 PNG.
const LOGO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('a quotation is prepared, approved, printed and turned into an invoice', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const year = new Date().getFullYear();

  await page.goto('/register');
  await page.getByLabel('Company name').fill('Lahore Supplies');
  await page.getByLabel('Your name').fill('Sana Ahmed');
  await page.getByLabel('Work email').fill(`docs${Date.now()}@example.com`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Company settings' })).toBeVisible();

  await page.getByRole('tab', { name: 'Tax rates' }).click();
  await page.getByLabel('Tax name').fill('GST');
  await page.getByLabel('Rate %').fill('17');
  await page.getByRole('checkbox', { name: 'Default' }).check();
  await page.getByRole('button', { name: 'Add rate' }).click();
  await expect(page.getByText('(default for new items)')).toBeVisible();

  await page.getByRole('tab', { name: 'Branding' }).click();
  await page.getByLabel('Upload logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: LOGO });
  await expect(page.getByRole('img', { name: 'Logo' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Bright Foods');
  await page.getByLabel('City').fill('Lahore');
  await page.getByRole('button', { name: 'Add contact' }).click();
  await page.getByLabel('Contact 1 name').fill('Bilal');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Bright Foods' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Quotations', exact: true }).click();
  await page.getByRole('button', { name: 'New quotation' }).click();
  await page.getByLabel('Customer').selectOption({ label: 'Bright Foods' });
  await page.getByLabel('Item 1 description').fill('Office chairs');
  await page.getByLabel('Item 1 quantity').fill('4');
  await page.getByLabel('Item 1 unit price').fill('2500');
  await page.getByRole('button', { name: /GST 17%/ }).click();
  const preview = page.getByRole('complementary', { name: 'Preview' });
  await expect(preview).toContainText('PKR 11,700.00');
  await page.screenshot({ path: 'e2e/.shots/editor.png', fullPage: true });
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('heading', { name: 'Quotation (draft)' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Item 1 quantity').fill('5');
  await expect(preview).toContainText('PKR 14,625.00');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('PKR 14,625.00')).toBeVisible();

  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('heading', { name: `Quotation QUO-${year}-0001` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);

  const linked = page.waitForResponse((r) => r.url().endsWith('/pdf-link') && r.ok());
  await page.getByRole('button', { name: 'Open PDF' }).click();
  const { url } = await (await linked).json();
  const pdf = await page.request.get(url);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
  for (const other of page.context().pages()) if (other !== page) await other.close();

  await page.getByRole('button', { name: 'Create invoice' }).click();
  await expect(page.getByRole('heading', { name: 'Invoice (draft)' })).toBeVisible();
  await expect(page.getByRole('link', { name: `From QUO-${year}-0001` })).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('heading', { name: `Invoice INV-${year}-0001` })).toBeVisible();

  await page.getByRole('button', { name: 'Create credit note' }).click();
  await expect(page.getByRole('heading', { name: 'Credit note (draft)' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Item 1 quantity').fill('1');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('heading', { name: `Credit note CN-${year}-0001` })).toBeVisible();
  await page.getByRole('link', { name: `From INV-${year}-0001` }).click();
  await expect(page.getByText('PKR 11,700.00')).toBeVisible();
  await page.screenshot({ path: 'e2e/.shots/invoice.png', fullPage: true });

  await page.getByRole('link', { name: 'All documents' }).click();
  await page.getByLabel('Search documents').fill('Bright');
  await expect(page.getByRole('row')).toHaveCount(4);
  await page.getByLabel('Type').selectOption('invoice');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByLabel('Status').selectOption('overdue');
  await expect(page.getByText('Nothing matches')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('row')).toHaveCount(4);
  await page.screenshot({ path: 'e2e/.shots/documents.png' });

  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/invoices/new');
  await expect(page.getByRole('heading', { name: 'New invoice' })).toBeVisible();
  await page.getByLabel('Item 1 description').fill('A very long description '.repeat(6));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'e2e/.shots/editor-phone.png', fullPage: true });

  expect(errors).toEqual([]);
});
