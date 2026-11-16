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

/** Sign-in errors that mean the account itself is gone or switched off. */
const GONE = ['auth/user-not-found', 'auth/user-disabled', 'auth/user-token-expired', 'auth/invalid-user-token'];

/** The last role and company this phone saw for someone, for opening the app with no signal. */
function remember(uid: string, claims: Record<string, unknown>) {
  try {
    localStorage.setItem(`siteStreak.claims.${uid}`, JSON.stringify({ orgId: claims.orgId, role: claims.role, demo: claims.demo, admin: claims.admin }));
  } catch {
    /* Private window: nothing to remember. */
  }
}
function recalled(uid: string): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(`siteStreak.claims.${uid}`) ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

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
        let claims: Record<string, unknown>;
        try {
          claims = (await user.getIdTokenResult()).claims;
          remember(user.uid, claims);
        } catch (err) {
          // The account is gone (deleted, perhaps on another phone) or switched off: back to sign-in.
          const code = (err as { code?: string }).code ?? '';
          if (GONE.includes(code)) {
            await signOut(auth).catch(() => undefined);
            return;
          }
          // No signal and the sign-in needs renewing: carry on with what this phone last saw, so
          // reports still work offline on site. It renews when the signal comes back.
          claims = recalled(user.uid);
        }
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
        // Their place in the company is gone (an admin removed them, or a demo ran out): renew the
        // sign-in once, which now has no company (or is ended), so the app leaves the company's
        // screens instead of sitting on stale ones. Not from the phone's own cache, which can be empty offline.
        if (!snap.exists() && !snap.metadata.fromCache && renewedFor.current !== 'gone') {
          renewedFor.current = 'gone';
          void auth.currentUser?.getIdToken(true).catch(() => signOut(auth).catch(() => undefined));
          return;
        }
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
