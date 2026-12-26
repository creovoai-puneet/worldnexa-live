import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { DEV_CONFIG } from '../lib/devConfig';
import { auth, googleProvider } from '../lib/firebase';
import { setLocalSessionUid } from '../lib/localStore';
import { isVerifiedAdminIdentity } from '../lib/profileLinking';
import { linkOrLoadFirebaseProfile, loadUserProfile, upsertUserOnboarding } from '../lib/dataService';
import { updateRouteSeo } from '../lib/seo';
import type { AccountType, AppRoute, CurrencyCode, UserPrivate } from '../lib/types';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  emailVerified: boolean;
}

export interface OnboardingProfileInput {
  displayName: string;
  phone?: string;
  accountType: AccountType;
  country: string;
  currency: CurrencyCode;
  bio?: string;
  skills?: string[];
  companyName?: string;
  headline?: string;
}

interface AppContextValue {
  route: AppRoute;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  navigate: (next: AppRoute, options?: { q?: string }) => void;
  currency: CurrencyCode;
  setCurrency: (code: CurrencyCode) => void;
  user: AuthUser | null;
  firebaseUser: FirebaseUser | null;
  profile: UserPrivate | null;
  authReady: boolean;
  isAdmin: boolean;
  needsOnboarding: boolean;
  signInWithGoogle: () => Promise<void>;
  completeProfileOnboarding: (data: OnboardingProfileInput) => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
  toast: ToastMessage | null;
  dismissToast: () => void;
}

const VALID_ROUTES: AppRoute[] = [
  '/',
  '/products',
  '/services',
  '/jobs',
  '/projects',
  '/partnerships',
  '/companies',
  '/pricing',
  '/auth',
  '/dashboard',
  '/admin',
];

function parseRoute(pathname: string): AppRoute {
  const clean = pathname === '' ? '/' : pathname.replace(/\/+$/, '') || '/';
  return VALID_ROUTES.includes(clean as AppRoute) ? (clean as AppRoute) : '/';
}

function toAuthUser(fbUser: FirebaseUser): AuthUser {
  return {
    uid: fbUser.uid,
    email: fbUser.email || '',
    displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'WORLDNEXA Member',
    photoURL: fbUser.photoURL || null,
    emailVerified: fbUser.emailVerified,
  };
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname));
  const [searchQuery, setSearchQuery] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('q') || '';
  });
  const [currency, setCurrencyState] = useState<CurrencyCode>(() => {
    const saved = window.localStorage.getItem('worldnexa_currency');
    const allowed: CurrencyCode[] = ['USD', 'EUR', 'GBP', 'INR', 'AED', 'SGD', 'JPY'];
    return allowed.includes(saved as CurrencyCode) ? (saved as CurrencyCode) : DEV_CONFIG.defaultCurrency;
  });
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserPrivate | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const dismissToast = useCallback(() => setToast(null), []);

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4200);
  }, []);

  const setCurrency = useCallback((code: CurrencyCode) => {
    setCurrencyState(code);
    try {
      window.localStorage.setItem('worldnexa_currency', code);
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  }, []);

  const navigate = useCallback((next: AppRoute, options?: { q?: string }) => {
    const url = options?.q ? `${next}?q=${encodeURIComponent(options.q)}` : next;
    if (window.location.pathname + window.location.search !== url) {
      window.history.pushState({}, '', url);
    }
    setRoute(next);
    if (options?.q !== undefined) {
      setSearchQuery(options.q);
    }
    updateRouteSeo(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    updateRouteSeo(route);
    const onPopState = () => {
      const next = parseRoute(window.location.pathname);
      setRoute(next);
      const params = new URLSearchParams(window.location.search);
      setSearchQuery(params.get('q') || '');
      updateRouteSeo(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [route]);

  useEffect(() => {
    // Clear any legacy local-only session pointer so Firebase Auth is the single source of truth.
    setLocalSessionUid(null);

    let active = true;
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      void (async () => {
        if (!active) return;
        if (!fbUser) {
          setFirebaseUser(null);
          setUser(null);
          setProfile(null);
          setAuthReady(true);
          return;
        }

        const mapped = toAuthUser(fbUser);
        setFirebaseUser(fbUser);
        setUser(mapped);

        try {
          const { profile: linkedProfile, migratedFromUid } = await linkOrLoadFirebaseProfile({
            uid: mapped.uid,
            email: mapped.email,
            displayName: mapped.displayName,
          });
          if (!active) return;
          setProfile(linkedProfile);
          if (linkedProfile) {
            setCurrencyState(linkedProfile.currency);
          }
          if (migratedFromUid) {
            notify('Existing marketplace profile linked to your Firebase account.', 'success');
          }
        } catch {
          if (active) {
            setProfile(null);
          }
        } finally {
          if (active) {
            setAuthReady(true);
          }
        }
      })();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [notify]);

  const refreshProfile = useCallback(async () => {
    const uid = auth.currentUser?.uid || user?.uid;
    if (!uid) {
      setProfile(null);
      return;
    }
    const loaded = await loadUserProfile(uid);
    setProfile(loaded);
    if (loaded) {
      setCurrencyState(loaded.currency);
    }
  }, [user?.uid]);

  const getIdToken = useCallback(
    async (forceRefresh = false): Promise<string | null> => {
      const current = auth.currentUser;
      if (!current) return null;
      try {
        return await current.getIdToken(forceRefresh);
      } catch (err) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : '';
        if (!forceRefresh && code !== 'auth/user-disabled') {
          try {
            return await current.getIdToken(true);
          } catch {
            // Fall through to sign out on permanently expired/revoked session.
          }
        }
        await signOut(auth).catch(() => undefined);
        setFirebaseUser(null);
        setUser(null);
        setProfile(null);
        notify('Your session expired. Please sign in again.', 'error');
        return null;
      }
    },
    [notify]
  );

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      notify('Signed in with Firebase Authentication.', 'success');
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        notify('Sign-in was cancelled.', 'info');
      } else if (code === 'auth/unauthorized-domain') {
        notify('This domain is not authorized for Firebase sign-in. Add it in Firebase Console.', 'error');
      } else {
        notify(err instanceof Error ? err.message : 'Unable to sign in with Google.', 'error');
      }
      throw err;
    }
  }, [notify]);

  const completeProfileOnboarding = useCallback(
    async (data: OnboardingProfileInput) => {
      const current = auth.currentUser;
      if (!current) {
        notify('Sign in with Firebase Authentication first.', 'error');
        throw new Error('Authentication required before creating a profile.');
      }
      const created = await upsertUserOnboarding(
        current.uid,
        {
          displayName: data.displayName || current.displayName || 'WORLDNEXA Member',
          email: current.email || '',
          phone: data.phone,
          accountType: data.accountType,
          country: data.country,
          currency: data.currency,
          bio: data.bio,
          skills: data.skills,
          companyName: data.companyName,
          headline: data.headline,
        },
        !profile
      );
      setProfile(created);
      setCurrencyState(created.currency);
      notify('Marketplace profile saved to your Firebase account.', 'success');
    },
    [profile, notify]
  );

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    setLocalSessionUid(null);
    setFirebaseUser(null);
    setUser(null);
    setProfile(null);
    notify('You have been signed out.', 'info');
    navigate('/');
  }, [navigate, notify]);

  const isAdmin = useMemo(() => {
    if (!user) return false;
    return isVerifiedAdminIdentity(user.email, user.emailVerified, DEV_CONFIG.adminEmail);
  }, [user]);

  const needsOnboarding = Boolean(authReady && user && !profile);

  const value = useMemo<AppContextValue>(
    () => ({
      route,
      searchQuery,
      setSearchQuery,
      navigate,
      currency,
      setCurrency,
      user,
      firebaseUser,
      profile,
      authReady,
      isAdmin,
      needsOnboarding,
      signInWithGoogle,
      completeProfileOnboarding,
      getIdToken,
      signOutUser,
      refreshProfile,
      notify,
      toast,
      dismissToast,
    }),
    [
      route,
      searchQuery,
      navigate,
      currency,
      setCurrency,
      user,
      firebaseUser,
      profile,
      authReady,
      isAdmin,
      needsOnboarding,
      signInWithGoogle,
      completeProfileOnboarding,
      getIdToken,
      signOutUser,
      refreshProfile,
      notify,
      toast,
      dismissToast,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
