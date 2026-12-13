'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import type { AuthUser } from '@/lib/auth';

interface AuthContextValue {
  user: AuthUser | null;
  setUser: (user: AuthUser | null) => void;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  setUser: () => {},
  refresh: async () => {},
});

export function AuthProvider({
  initialUser,
  children,
}: {
  initialUser: AuthUser | null;
  children: React.ReactNode;
}) {
  const [clientState, setClientState] = useState<{ base: AuthUser | null; user: AuthUser | null }>({
    base: initialUser,
    user: initialUser,
  });

  const user = clientState.base === initialUser ? clientState.user : initialUser;

  const setUser = useCallback(
    (nextUser: AuthUser | null) => {
      setClientState({ base: initialUser, user: nextUser });
    },
    [initialUser]
  );

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      if (!res.ok) return;
      const data = await res.json();
      if (data && Object.hasOwn(data, 'user')) {
        setClientState({ base: initialUser, user: data.user ?? null });
      }
    } catch {
      // Preserve current auth state on transient network failure.
    }
  }, [initialUser]);

  return (
    <AuthContext.Provider value={{ user, setUser, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
