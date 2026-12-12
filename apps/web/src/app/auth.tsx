/** Sign-in state. The access token stays in memory; the refresh token is an HttpOnly cookie. */
import { createApiClient, createSession, type Me, type TokenResponse } from '@flowdocs/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';
export const WEB_HEADERS = { 'X-FlowDocs-Client': 'web' };

// Sends the refresh cookie; only the /auth routes use it.
export const authApi = createApiClient(API_URL, {
  credentials: 'include',
  headers: WEB_HEADERS,
  fetch: (request) => globalThis.fetch(request),
});

let signedOut = () => {};

async function refreshCookie(): Promise<TokenResponse | null> {
  const run = async () => {
    const { data, response } = await authApi.POST('/api/v1/auth/refresh', { body: {} });
    if (data) return data;
    if (response.status === 401 || response.status === 403) return null;
    throw new Error('Could not renew the session.');
  };
  // A lock keeps two open tabs from using the same single-use token at once.
  return navigator.locks ? navigator.locks.request('flowdocs-refresh', run) : run();
}

export const session = createSession({
  baseUrl: API_URL,
  refresh: async () => (await refreshCookie())?.access_token ?? null,
  onSignedOut: () => signedOut(),
});
export const api = session.api;

interface Auth {
  user: Me | null;
  loading: boolean;
  signIn: (tokens: TokenResponse) => void;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<Auth | null>(null);

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider is missing');
  return auth;
}

let restoring: Promise<TokenResponse | null> | null = null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queries = useQueryClient();
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const value = useMemo<Auth>(() => {
    const signIn = (tokens: TokenResponse) => {
      session.setToken(tokens.access_token);
      setUser(tokens.user);
    };
    const clear = () => {
      session.setToken(null);
      setUser(null);
      queries.clear();
    };
    signedOut = clear;
    return {
      user,
      loading,
      signIn,
      signOut: async () => {
        await authApi.POST('/api/v1/auth/logout', { body: {} }).catch(() => {});
        clear();
      },
      reload: async () => {
        const { data } = await api.GET('/api/v1/auth/me');
        if (data) setUser(data);
      },
      can: (permission) => !!user?.permissions.includes(permission),
    };
  }, [user, loading, queries]);

  useEffect(() => {
    restoring ??= refreshCookie().catch(() => null);
    void restoring.then((tokens) => {
      if (tokens) value.signIn(tokens);
      setLoading(false);
    });
    // Runs once, when the app opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
