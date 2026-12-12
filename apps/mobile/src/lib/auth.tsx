import type { Me, TokenResponse } from '@flowdocs/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { renewTokens, revokeAndClear, setSignedOutHandler, storeTokens } from './api';
import { saveUser, savedUser, wipeOffline } from './offline';
import { registerForPush } from './push';

export type AuthStatus = 'loading' | 'offline' | 'signedOut' | 'signedIn';

const RECONNECT_MS = 20_000;

interface Auth {
  status: AuthStatus;
  user: Me | null;
  /** Signed in, but the server has not been reachable: screens show saved data. */
  offline: boolean;
  signIn: (tokens: TokenResponse) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => Promise<void>;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<Auth | null>(null);

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider is missing');
  return auth;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queries = useQueryClient();
  const [state, setState] = useState<{ status: AuthStatus; user: Me | null; offline: boolean }>({
    status: 'loading',
    user: null,
    offline: false,
  });

  const clear = useCallback(() => {
    queries.clear();
    void wipeOffline();
    setState({ status: 'signedOut', user: null, offline: false });
  }, [queries]);

  const restore = useCallback(async () => {
    try {
      const tokens = await renewTokens();
      if (!tokens) {
        clear();
        return;
      }
      void saveUser(tokens.user);
      setState({ status: 'signedIn', user: tokens.user, offline: false });
    } catch {
      const user = await savedUser();
      setState({ status: user ? 'signedIn' : 'offline', user, offline: !!user });
    }
  }, [clear]);

  useEffect(() => {
    if (state.status === 'signedIn' && !state.offline) void registerForPush();
  }, [state.status, state.offline]);

  // Keeps trying while offline; on success the saved screens refresh with live data.
  useEffect(() => {
    if (!state.offline) return;
    const timer = setInterval(() => {
      void restore().then(() => queries.invalidateQueries());
    }, RECONNECT_MS);
    return () => clearInterval(timer);
  }, [state.offline, restore, queries]);

  useEffect(() => {
    setSignedOutHandler(clear);
    void restore();
  }, [clear, restore]);

  const value = useMemo<Auth>(
    () => ({
      ...state,
      signIn: async (tokens) => {
        await storeTokens(tokens);
        await saveUser(tokens.user);
        setState({ status: 'signedIn', user: tokens.user, offline: false });
      },
      signOut: async () => {
        await revokeAndClear();
        clear();
      },
      retry: async () => {
        setState({ status: 'loading', user: null, offline: false });
        await restore();
      },
      can: (permission) => !!state.user?.permissions.includes(permission),
    }),
    [state, clear, restore],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
