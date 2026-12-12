/** Attaches the access token and renews it once, safely, when it expires. */
import { createApiClient } from './client';

export interface SessionOptions {
  baseUrl: string;
  /**
   * Performs POST /auth/refresh. Resolves to a new access token, or null when the server
   * ended the session. Throws when the server could not be asked, which keeps the user
   * signed in.
   */
  refresh: () => Promise<string | null>;
  onSignedOut: () => void;
}

export function createSession({ baseUrl, refresh, onSignedOut }: SessionOptions) {
  let accessToken: string | null = null;
  let renewing: Promise<string | null> | null = null;

  // Refresh tokens are single use, so parallel requests must share one renewal.
  const renew = () => {
    renewing ??= refresh()
      .then((token) => (accessToken = token))
      .finally(() => {
        renewing = null;
      });
    return renewing;
  };

  const send = async (request: Request) => {
    const retry = request.clone();
    if (accessToken) request.headers.set('Authorization', `Bearer ${accessToken}`);
    const response = await globalThis.fetch(request);
    if (response.status !== 401 || !accessToken) return response;
    const token = await renew();
    if (!token) {
      onSignedOut();
      return response;
    }
    retry.headers.set('Authorization', `Bearer ${token}`);
    return globalThis.fetch(retry);
  };

  return {
    api: createApiClient(baseUrl, { fetch: send }),
    renew,
    setToken: (token: string | null) => {
      accessToken = token;
    },
    getToken: () => accessToken,
  };
}
