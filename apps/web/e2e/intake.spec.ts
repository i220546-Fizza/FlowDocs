import { expect, test } from '@playwright/test';

const password = 'correct-horse-battery';

/** A one page PDF with these lines of real text. */
function pdf(lines: string[]): Buffer {
  const stream = `BT /F1 12 Tf 72 760 Td ${lines.map((l) => `(${l}) Tj 0 -20 Td`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out);
}

test('a received bill is read by the worker, checked and filed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/register');
  await page.getByLabel('Company name').fill('Intake Traders');
  await page.getByLabel('Your name').fill('Owner');
  await page.getByLabel('Work email').fill(`in${Date.now()}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Company settings' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Document storage' }).click();
  await page.getByLabel('File to upload').setInputFiles({
    name: 'bill.pdf',
    mimeType: 'application/pdf',
    buffer: pdf(['Sunrise Packaging', 'TAX INVOICE', 'Invoice No: SP-77', 'Invoice Date: 05/11/2026', 'Due Date: 20/11/2026', 'Grand Total PKR 5,400.00']),
  });
  await expect(page.getByLabel('Document number')).toHaveValue('SP-77', { timeout: 20_000 });
  await expect(page.getByLabel('Total')).toHaveValue('5400.00');
  await page.getByRole('button', { name: 'Add “Sunrise Packaging” as a vendor' }).click();
  await expect(page.getByLabel('Vendor')).not.toHaveValue('');
  await page.screenshot({ path: 'e2e/.shots/review.png', fullPage: true });
  await page.getByRole('button', { name: 'Confirm and file' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  expect(errors).toEqual([]);
});
