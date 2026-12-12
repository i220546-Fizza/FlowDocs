import * as SecureStore from 'expo-secure-store';

import { renewTokens } from './api';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => 'stored-token'),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const respond = (status: number, body: unknown) =>
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  );

afterEach(() => jest.clearAllMocks());

test('a rejected token is removed from the device', async () => {
  respond(401, { detail: 'Your session has ended.' });
  await expect(renewTokens()).resolves.toBeNull();
  expect(SecureStore.deleteItemAsync).toHaveBeenCalled();
});

test('a server fault keeps the user signed in', async () => {
  respond(503, { detail: 'down' });
  await expect(renewTokens()).rejects.toThrow();
  expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
});

test('a new token replaces the stored one', async () => {
  respond(200, { access_token: 'a', refresh_token: 'next', expires_in: 900, user: {} });
  await renewTokens();
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('flowdocs.refresh', 'next');
});
