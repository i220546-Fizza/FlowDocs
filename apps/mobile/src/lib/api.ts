/** The API client. The refresh token lives in the device keychain; the access token in memory. */
import { createApiClient, createSession, type TokenResponse } from '@flowdocs/api-client';
import * as SecureStore from 'expo-secure-store';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000';
const KEY = 'flowdocs.refresh';
const fetcher = (request: Request) => globalThis.fetch(request);

export const authApi = createApiClient(API_URL, { fetch: fetcher });

let signedOut = () => {};
export function setSignedOutHandler(handler: () => void) {
  signedOut = handler;
}

export async function storeTokens(tokens: TokenResponse) {
  await SecureStore.setItemAsync(KEY, tokens.refresh_token ?? '');
  session.setToken(tokens.access_token);
}

export async function clearTokens() {
  session.setToken(null);
  await SecureStore.deleteItemAsync(KEY);
}

/** Null means signed out. Throws when the server could not be asked. */
export async function renewTokens(): Promise<TokenResponse | null> {
  const refresh_token = await SecureStore.getItemAsync(KEY);
  if (!refresh_token) return null;
  const { data, response } = await authApi.POST('/api/v1/auth/refresh', {
    body: { refresh_token },
  });
  if (data) {
    await storeTokens(data);
    return data;
  }
  if (response.status !== 401) throw new Error('Could not renew the session.');
  await clearTokens();
  return null;
}

export async function revokeAndClear() {
  const refresh_token = await SecureStore.getItemAsync(KEY);
  await clearTokens();
  if (refresh_token) {
    await authApi.POST('/api/v1/auth/logout', { body: { refresh_token } }).catch(() => {});
  }
}

export const session = createSession({
  baseUrl: API_URL,
  refresh: async () => (await renewTokens())?.access_token ?? null,
  onSignedOut: () => signedOut(),
});
export const api = session.api;
