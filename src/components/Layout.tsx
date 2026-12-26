import { useState, type ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CURRENCY_LIST } from '../lib/currencies';
import type { AppRoute, CurrencyCode } from '../lib/types';

const PRIMARY_NAV: Array<{ label: string; route: AppRoute }> = [
  { label: 'Products', route: '/products' },
  { label: 'Services', route: '/services' },
  { label: 'Jobs', route: '/jobs' },
  { label: 'Projects', route: '/projects' },
  { label: 'Partners', route: '/partnerships' },
];

export function Layout({ children }: { children: ReactNode }) {
  const { route, navigate, user, isAdmin, currency, setCurrency, toast, dismissToast } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNav = (target: AppRoute) => {
    setMobileOpen(false);
    navigate(target);
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single wordmark text element */}
          <button
            type="button"
            onClick={() => handleNav('/')}
            className="font-display text-lg font-bold tracking-[0.06em] text-[#0B1F3A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            WORLDNEXA
          </button>

          {/* Zone 2: 5 concise single-line text links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
            {PRIMARY_NAV.map((item) => {
              const active = route === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => handleNav(item.route)}
                  className={`text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                    active
                      ? 'text-blue-700 border-b border-blue-700'
                      : 'text-slate-600 hover:text-[#0B1F3A] border-b border-transparent hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleNav(user ? '/dashboard' : '/auth')}
              className="hidden md:inline-flex items-center justify-center px-4 py-2 text-sm font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {user ? 'Workspace' : 'Sign In'}
            </button>
            <button
              type="button"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setMobileOpen((prev) => !prev)}
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-md border border-slate-200 text-[#0B1F3A] cursor-pointer"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white px-5 py-4 space-y-1">
            {[
              ...PRIMARY_NAV,
              { label: 'Companies', route: '/companies' as AppRoute },
              { label: 'Pricing', route: '/pricing' as AppRoute },
              ...(isAdmin ? [{ label: 'Admin', route: '/admin' as AppRoute }] : []),
            ].map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`block w-full text-left py-2.5 px-2 text-sm font-medium rounded-md ${
                  route === item.route ? 'bg-slate-100 text-blue-700' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => handleNav(user ? '/dashboard' : '/auth')}
                className="w-full py-2.5 px-4 text-sm font-medium bg-[#0B1F3A] text-white rounded-md"
              >
                {user ? 'Open Workspace' : 'Sign In / Register'}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">{children}</main>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#0B1F3A] text-white px-4 py-3 rounded-md shadow-lg border border-white/10 flex items-start justify-between gap-4"
        >
          <p className="text-sm leading-snug">
            <span className="font-semibold mr-1.5">
              {toast.tone === 'success' ? 'Done.' : toast.tone === 'error' ? 'Notice:' : 'Update:'}
            </span>
            {toast.text}
          </p>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="text-white/70 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Footer */}
      <footer className="bg-[#0B1F3A] text-slate-300 border-t border-[#1E3A63]">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-14">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
            <div>
              <p className="font-display text-lg font-bold tracking-[0.06em] text-white mb-2">WORLDNEXA</p>
              <p className="text-sm text-slate-300 leading-relaxed mb-5">
                One World. One Marketplace. Endless Opportunities.
              </p>
              <label className="block text-xs text-slate-400 mb-1.5" htmlFor="footer-currency">
                Display Currency
              </label>
              <select
                id="footer-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full max-w-[180px] bg-[#132C4E] border border-slate-600 text-white text-sm rounded-md px-3 py-2 cursor-pointer"
              >
                {CURRENCY_LIST.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.code} — {item.symbol.trim()}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-white mb-3">Marketplace</h3>
              <ul className="space-y-2 text-sm">
                <li><button type="button" onClick={() => handleNav('/products')} className="hover:text-white cursor-pointer">Product Marketplace</button></li>
                <li><button type="button" onClick={() => handleNav('/services')} className="hover:text-white cursor-pointer">Business Services</button></li>
                <li><button type="button" onClick={() => handleNav('/companies')} className="hover:text-white cursor-pointer">Company Directory</button></li>
                <li><button type="button" onClick={() => handleNav('/partnerships')} className="hover:text-white cursor-pointer">Partnerships</button></li>
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-white mb-3">Talent &amp; Work</h3>
              <ul className="space-y-2 text-sm">
                <li><button type="button" onClick={() => handleNav('/jobs')} className="hover:text-white cursor-pointer">International Jobs</button></li>
                <li><button type="button" onClick={() => handleNav('/projects')} className="hover:text-white cursor-pointer">Freelance Projects</button></li>
                <li><button type="button" onClick={() => handleNav('/pricing')} className="hover:text-white cursor-pointer">Plans &amp; Featured Listings</button></li>
                <li><button type="button" onClick={() => handleNav(user ? '/dashboard' : '/auth')} className="hover:text-white cursor-pointer">Member Workspace</button></li>
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-white mb-3">Platform &amp; SEO</h3>
              <ul className="space-y-2 text-sm">
                <li><button type="button" onClick={() => handleNav('/admin')} className="hover:text-white cursor-pointer">Admin Console</button></li>
                <li><a href="/sitemap.xml" className="hover:text-white">XML Sitemap</a></li>
                <li><a href="/robots.txt" className="hover:text-white">Robots.txt</a></li>
                <li><span className="text-slate-400">Default Language: English</span></li>
              </ul>
            </div>
          </div>

          <div className="mt-12 pt-6 border-t border-[#1E3A63] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-slate-400">
            <p>© {new Date().getFullYear()} WORLDNEXA. All rights reserved.</p>
            <p>Secured with Firebase Authentication &amp; server-side payment verification.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
