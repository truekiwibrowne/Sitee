import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { isRole, paths, type UserClaims } from '@site-streak/shared';
import { auth, db } from '../lib/firebase';

type AuthState = {
  loading: boolean;
  user: User | null;
  /** Null when signed in but an admin hasn't given this person a role yet. */
  claims: UserClaims | null;
  /** Re-fetches the token, e.g. after an admin has just set the role. */
  refreshClaims: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ loading: boolean; user: User | null; claims: UserClaims | null }>({
    loading: true,
    user: null,
    claims: null,
  });

  useEffect(
    () =>
      onIdTokenChanged(auth, async (user) => {
        if (!user) {
          setState({ loading: false, user: null, claims: null });
          return;
        }
        const { claims } = await user.getIdTokenResult();
        const valid = typeof claims.orgId === 'string' && isRole(claims.role);
        setState({
          loading: false,
          user,
          claims: valid
            ? { orgId: claims.orgId as string, role: claims.role as UserClaims['role'], demo: claims.demo === true, admin: claims.admin === true }
            : null,
        });
      }),
    [],
  );

  // When an admin changes this person's role or admin tick (People), the user doc changes but the
  // sign-in token keeps the old claims for up to an hour. Watch the doc and renew the token when
  // they differ, once per change, so the app switches straight away (also on their other devices).
  const uid = state.user?.uid ?? null;
  const orgId = state.claims?.orgId ?? null;
  const role = state.claims?.role ?? null;
  const admin = state.claims?.admin ?? false;
  const renewedFor = useRef('');
  useEffect(() => {
    if (!uid || !orgId) return;
    return onSnapshot(
      doc(db, `${paths.users(orgId)}/${uid}`),
      (snap) => {
        const data = snap.data();
        if (!data || !isRole(data.role)) return;
        const want = `${data.role}/${data.admin === true}`;
        if (want === `${role}/${admin}` || want === renewedFor.current) return;
        renewedFor.current = want;
        void auth.currentUser?.getIdToken(true);
      },
      () => {
        /* Removed from the company, or offline: nothing to follow. */
      },
    );
  }, [uid, orgId, role, admin]);

  const value: AuthState = {
    ...state,
    refreshClaims: async () => {
      await auth.currentUser?.getIdToken(true);
    },
    signOut: () => signOut(auth),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
