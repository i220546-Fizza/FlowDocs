import { expect, test } from '@playwright/test';

/** A one page PDF, so the upload, the worker and the preview are all exercised. */
function pdf(line: string): Buffer {
  const stream = `BT /F1 12 Tf 72 760 Td (${line}) Tj ET`;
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

test('sign up, stay signed in, and have the worker read an upload', async ({ page, request }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) problems.push(message.text());
  });

  const home = await request.get('/');
  expect(home.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect((await request.get('/api/v1/health/ready')).status()).toBe(200);

  await page.goto('/register');
  await page.getByLabel('Company name').fill('Smoke Traders');
  await page.getByLabel('Your name').fill('Owner');
  await page.getByLabel('Work email').fill(`smoke${Date.now()}@example.com`);
  await page.getByLabel('Password').fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { name: 'Company settings' })).toBeVisible();

  // The session cookie is Secure here, so this also checks TLS end to end.
  await page.reload();
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, Owner' })).toBeVisible();

  await nav.getByRole('link', { name: 'Document storage' }).click();
  await page.getByLabel('File to upload').setInputFiles({ name: 'bill.pdf', mimeType: 'application/pdf', buffer: pdf('Invoice No: SM-1') });
  await expect(page.getByLabel('Document number')).toHaveValue('SM-1', { timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Download original' })).toBeVisible();
  expect(problems).toEqual([]);
});
