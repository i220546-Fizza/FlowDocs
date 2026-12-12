import type { Me, TokenResponse } from '@flowdocs/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { renewTokens, revokeAndClear, setSignedOutHandler, storeTokens } from './api';
import { registerForPush } from './push';

export type AuthStatus = 'loading' | 'offline' | 'signedOut' | 'signedIn';

interface Auth {
  status: AuthStatus;
  user: Me | null;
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
  const [state, setState] = useState<{ status: AuthStatus; user: Me | null }>({
    status: 'loading',
    user: null,
  });

  const clear = useCallback(() => {
    queries.clear();
    setState({ status: 'signedOut', user: null });
  }, [queries]);

  const restore = useCallback(async () => {
    try {
      const tokens = await renewTokens();
      setState(
        tokens ? { status: 'signedIn', user: tokens.user } : { status: 'signedOut', user: null },
      );
    } catch {
      setState({ status: 'offline', user: null });
    }
  }, []);

  useEffect(() => {
    if (state.status === 'signedIn') void registerForPush();
  }, [state.status]);

  useEffect(() => {
    setSignedOutHandler(clear);
    void restore();
  }, [clear, restore]);

  const value = useMemo<Auth>(
    () => ({
      ...state,
      signIn: async (tokens) => {
        await storeTokens(tokens);
        setState({ status: 'signedIn', user: tokens.user });
      },
      signOut: async () => {
        await revokeAndClear();
        clear();
      },
      retry: async () => {
        setState({ status: 'loading', user: null });
        await restore();
      },
      can: (permission) => !!state.user?.permissions.includes(permission),
    }),
    [state, clear, restore],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
