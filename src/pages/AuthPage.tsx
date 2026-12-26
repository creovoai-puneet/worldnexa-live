import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CURRENCY_LIST } from '../lib/currencies';
import type { AccountType, CurrencyCode } from '../lib/types';

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string }> = [
  { value: 'company', label: 'Company / Enterprise' },
  { value: 'manufacturer', label: 'Manufacturer' },
  { value: 'supplier', label: 'Supplier / Exporter' },
  { value: 'buyer', label: 'Buyer' },
  { value: 'seller', label: 'Seller' },
  { value: 'client', label: 'Client' },
  { value: 'freelancer', label: 'Freelancer' },
];

export function AuthPage() {
  const { user, profile, authReady, isAdmin, signInWithGoogle, completeProfileOnboarding, signOutUser, navigate } = useApp();

  const [displayName, setDisplayName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('company');
  const [country, setCountry] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName((prev) => prev || user.displayName || '');
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user && profile) {
      navigate(isAdmin ? '/admin' : '/dashboard');
    }
  }, [authReady, user, profile, isAdmin, navigate]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to complete Google Sign-In.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleCompleteOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      await completeProfileOnboarding({
        displayName: displayName.trim(),
        phone,
        accountType,
        country,
        currency,
        bio,
        skills: skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 12),
        headline,
        companyName,
      });
      navigate(isAdmin ? '/admin' : '/dashboard');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save your marketplace profile.');
    } finally {
      setSaving(false);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-lg mx-auto px-5 py-24 text-center text-sm text-slate-600">
        Verifying Firebase Authentication session...
      </div>
    );
  }

  return (
    <div className="bg-[#F6F8FB] py-14 lg:py-20 px-5">
      <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* Firebase Authentication Sign-In */}
        <section className="bg-white border border-slate-200 rounded-lg p-7 lg:p-8">
          <p className="text-xs font-semibold text-blue-700 tracking-wide mb-2">
            Firebase Authentication
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A] mb-3">
            {user ? 'Account verified' : 'Sign in to WORLDNEXA'}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            One verified Firebase identity powers your buyer, seller, company, freelancer, admin, and Razorpay billing access across WORLDNEXA.
          </p>

          {errorMsg && (
            <div className="mb-5 p-3 border border-rose-300 bg-rose-50 rounded-md text-xs text-rose-900">
              {errorMsg}
            </div>
          )}

          {!user ? (
            <div className="space-y-4">
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleGoogleSignIn()}
                className="w-full py-3 px-5 bg-[#0B1F3A] text-white text-sm font-semibold rounded-md hover:bg-[#132C4E] disabled:opacity-60 transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-blue-300" />
                {signingIn ? 'Opening Google Sign-In...' : 'Continue with Google'}
              </button>
              <p className="text-xs text-slate-500 leading-relaxed">
                Uses your project&apos;s configured Google OAuth provider via Firebase Authentication. Existing marketplace profiles matching your verified email are linked automatically without losing data.
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-md p-4 bg-[#F6F8FB] space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#0B1F3A] truncate">{user.displayName}</p>
                  <p className="text-xs text-slate-600 truncate">{user.email}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-1 break-all">UID: {user.uid}</p>
                </div>
                <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
              </div>
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                <span className={user.emailVerified ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                  {user.emailVerified ? 'Email verified' : 'Email verification pending'}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-[#0B1F3A] font-medium cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Switch account
                </button>
              </div>
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-slate-200 space-y-2 text-xs text-slate-600">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p>
                Protected marketplace APIs, Firestore security rules, and Razorpay billing all validate your signed Firebase ID token server-side.
              </p>
            </div>
            <p className="text-[11px] text-slate-500 pl-6">
              Need Email/Password sign-in? Enable the Email/Password provider in Firebase Console Authentication settings to allow password accounts.
            </p>
          </div>
        </section>

        {/* Role & Profile Onboarding (Authenticated Firebase User) */}
        <section className="bg-white border border-slate-200 rounded-lg p-7 lg:p-8">
          <p className="text-xs font-semibold text-blue-700 tracking-wide mb-2">
            Marketplace Profile
          </p>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A] mb-2">
            {user ? 'Complete your member profile' : 'Sign in first to set up your role'}
          </h2>
          <p className="text-sm text-slate-600 mb-6">
            Choose your primary role (buyer, seller, company, manufacturer, supplier, client, or freelancer). You can participate across modules using the same Firebase UID.
          </p>

          <form onSubmit={handleCompleteOnboarding} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-name" className="block text-sm font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  disabled={!user}
                  minLength={2}
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm disabled:bg-slate-50 disabled:text-slate-400"
                />
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-sm font-medium text-slate-700 mb-1">Verified Email</label>
                <input
                  id="reg-email"
                  type="email"
                  disabled
                  value={user?.email || ''}
                  placeholder="Populated after Google Sign-In"
                  className="w-full border border-slate-200 rounded-md px-3 py-2 text-sm bg-slate-50 text-slate-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-type" className="block text-sm font-medium text-slate-700 mb-1">Account Type</label>
                <select
                  id="reg-type"
                  disabled={!user}
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as AccountType)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white disabled:bg-slate-50"
                >
                  {ACCOUNT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="reg-currency" className="block text-sm font-medium text-slate-700 mb-1">Currency</label>
                <select
                  id="reg-currency"
                  disabled={!user}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white disabled:bg-slate-50"
                >
                  {CURRENCY_LIST.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-country" className="block text-sm font-medium text-slate-700 mb-1">Country</label>
                <input
                  id="reg-country"
                  type="text"
                  required
                  disabled={!user}
                  maxLength={80}
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="India, Germany, UAE..."
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>
              <div>
                <label htmlFor="reg-phone" className="block text-sm font-medium text-slate-700 mb-1">Phone (Optional)</label>
                <input
                  id="reg-phone"
                  type="tel"
                  disabled={!user}
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-company" className="block text-sm font-medium text-slate-700 mb-1">Company (Optional)</label>
                <input
                  id="reg-company"
                  type="text"
                  disabled={!user}
                  maxLength={120}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>
              <div>
                <label htmlFor="reg-headline" className="block text-sm font-medium text-slate-700 mb-1">Headline (Optional)</label>
                <input
                  id="reg-headline"
                  type="text"
                  disabled={!user}
                  maxLength={160}
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-skills" className="block text-sm font-medium text-slate-700 mb-1">Skills / Focus (Comma-separated)</label>
              <input
                id="reg-skills"
                type="text"
                disabled={!user}
                maxLength={240}
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Supply Chain, Engineering, Trade Compliance"
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label htmlFor="reg-bio" className="block text-sm font-medium text-slate-700 mb-1">Bio (Optional)</label>
              <textarea
                id="reg-bio"
                rows={2}
                disabled={!user}
                maxLength={1000}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>

            <button
              type="submit"
              disabled={!user || saving}
              className="w-full py-2.5 px-5 bg-[#0B1F3A] text-white text-sm font-semibold rounded-md hover:bg-[#132C4E] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {saving ? 'Saving Profile...' : !user ? 'Sign in with Google first' : 'Save Profile & Open Workspace'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
