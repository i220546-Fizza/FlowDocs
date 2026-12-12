import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { themeCss } from '../src/css.ts';
import { themes } from '../src/index.ts';

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

test('text colors meet WCAG AA contrast in both themes', () => {
  for (const [name, t] of Object.entries(themes)) {
    const pairs = [
      [t.text, t.background], [t.text, t.surface], [t.textMuted, t.background],
      [t.textMuted, t.surface], [t.onPrimary, t.primary], [t.onSidebar, t.sidebar],
      [t.danger, t.surface], [t.text, t.subtle], [t.textMuted, t.subtle], [t.accentText, t.surface],
      [t.seaText, t.surface], [t.mustardText, t.surface], [t.accentText, t.subtle],
      [t.seaText, t.subtle], [t.mustardText, t.subtle],
    ] as const;
    for (const [fg, bg] of pairs) {
      assert.ok(contrast(fg, bg) >= 4.5, `${name}: ${fg} on ${bg} = ${contrast(fg, bg).toFixed(2)}`);
    }
  }
});

test('theme.css is up to date', () => {
  assert.equal(readFileSync(new URL('../theme.css', import.meta.url), 'utf8'), themeCss());
});
