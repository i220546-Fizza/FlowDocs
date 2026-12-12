import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { SystemStatus } from './SystemStatus';

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('shows which service is down on a 503', async () => {
  vi.stubGlobal('fetch', vi.fn(async () =>
    reply(503, { status: 'unavailable', database: true, queue: false })));
  render(<SystemStatus />);
  expect(await screen.findByText('Unavailable')).toBeTruthy();
  expect(screen.getByText('Connected')).toBeTruthy();
});

test('reports an unreachable API and recovers on retry', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValue(reply(200, { status: 'ok', database: true, queue: true }));
  vi.stubGlobal('fetch', fetch);
  render(<SystemStatus />);
  expect(await screen.findByText('Cannot reach the FlowDocs API.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(await screen.findAllByText('Connected')).toHaveLength(2);
});
