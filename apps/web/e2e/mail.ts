import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect } from '@playwright/test';

import { OUTBOX } from '../playwright.config';

/** The path of the link in the newest email to this address, once it has arrived. */
export async function emailedPath(to: string): Promise<string> {
  let path = '';
  await expect
    .poll(() => {
      for (const file of readdirSync(OUTBOX)) {
        const text = readFileSync(join(OUTBOX, file), 'utf8');
        if (text.startsWith(`To: ${to}\n`)) path = text.match(/https?:\/\/[^/]+(\/\S+)/)?.[1] ?? '';
      }
      return path;
    })
    .toBeTruthy();
  return path;
}
