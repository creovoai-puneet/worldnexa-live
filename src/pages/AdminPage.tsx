import { useCallback, useEffect, useState } from 'react';
import { Database, ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatMoney } from '../lib/currencies';
import {
  adminDeleteListing,
  adminResolveReport,
  adminToggleUserSuspended,
  adminUpdateCompanyStatus,
  adminUpdateProduct,
  adminUpdateService,
  fetchAdminSnapshot,
  fetchRazorpayStatus,
  initializeStarterCatalog,
} from '../lib/dataService';
import type { Company, Order, Product, RazorpayStatus, ReportItem, Service, SubscriptionRecord, UserPrivate } from '../lib/types';

type AdminTab = 'overview' | 'users' | 'companies' | 'listings' | 'reports' | 'payments';

export function AdminPage() {
  const { user, authReady, isAdmin, currency, navigate, notify } = useApp();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [data, setData] = useState<{
    users: UserPrivate[];
    companies: Company[];
    products: Product[];
    services: Service[];
    reports: ReportItem[];
    subscriptions: SubscriptionRecord[];
    orders: Order[];
  }>({ users: [], companies: [], products: [], services: [], reports: [], subscriptions: [], orders: [] });
  const [razorpay, setRazorpay] = useState<RazorpayStatus | null>(null);

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [snapshot, rzp] = await Promise.all([fetchAdminSnapshot(), fetchRazorpayStatus()]);
      setData(snapshot);
      setRazorpay(rzp);
    } catch {
      notify('Unable to load admin console records.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, notify]);

  useEffect(() => {
    if (authReady && isAdmin) {
      void loadAll();
    } else if (authReady) {
      setLoading(false);
    }
  }, [authReady, isAdmin, loadAll]);

  const handleSeed = async () => {
    if (!user) return;
    setSeeding(true);
    try {
      await initializeStarterCatalog(user.uid);
      notify('Local mock catalog has been reset to its default dataset.', 'success');
      await loadAll();
    } catch {
      notify('Failed to reset mock catalog.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady || (isAdmin && loading)) {
    return <div className="max-w-[1280px] mx-auto px-5 py-20 text-sm text-slate-500">Loading admin console...</div>;
  }

  if (!user || !isAdmin) {
    return (
      <div className="max-w-lg mx-auto px-5 py-24 text-center">
        <ShieldAlert className="w-10 h-10 text-slate-400 mx-auto mb-3" />
        <h1 className="font-display text-2xl font-bold text-[#0B1F3A] mb-2">Administrator Access Required</h1>
        <p className="text-sm text-slate-600 mb-6">
          This console is restricted to verified WORLDNEXA platform administrators.
        </p>
        <button
          type="button"
          onClick={() => navigate(user ? '/dashboard' : '/auth')}
          className="px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md cursor-pointer"
        >
          {user ? 'Return to Workspace' : 'Sign In'}
        </button>
      </div>
    );
  }

  const openReports = data.reports.filter((r) => r.status === 'open').length;

  return (
    <div className="bg-[#F6F8FB] min-h-[calc(100vh-4rem)] py-10">
      <div className="max-w-[1280px] mx-auto px-5 lg:px-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold text-blue-700 tracking-wide mb-1">Platform Administration</p>
            <h1 className="font-display text-3xl font-bold text-[#0B1F3A]">WORLDNEXA Control Console</h1>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeed()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Database className="w-4 h-4" />
            {seeding ? 'Resetting...' : 'Reset Mock Catalog'}
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-6 border-b border-slate-200">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'users', label: `Users (${data.users.length})` },
              { id: 'companies', label: `Companies (${data.companies.length})` },
              { id: 'listings', label: `Listings (${data.products.length + data.services.length})` },
              { id: 'reports', label: `Reports (${openReports} open)` },
              { id: 'payments', label: 'Payments & Subscriptions' },
            ] as Array<{ id: AdminTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-4 py-2 text-sm font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id ? 'bg-[#0B1F3A] text-white' : 'text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'overview' && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-5">
            {[
              { label: 'Registered Users', value: data.users.length },
              { label: 'Companies', value: data.companies.length },
              { label: 'Products & Services', value: data.products.length + data.services.length },
              { label: 'Open Reports', value: openReports },
              { label: 'Orders', value: data.orders.length },
              { label: 'Subscription Requests', value: data.subscriptions.length },
              { label: 'Verified Companies', value: data.companies.filter((c) => c.verified).length },
              { label: 'Payment Mode', value: razorpay?.configured ? razorpay.mode : 'Simulated' },
            ].map((stat) => (
              <div key={stat.label} className="bg-white border border-slate-200 rounded-lg p-5">
                <p className="text-xs text-slate-500">{stat.label}</p>
                <p className="font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums mt-1 capitalize">{stat.value}</p>
              </div>
            ))}
          </div>
        )}

        {tab === 'users' && (
          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="py-3 px-4">Member</th>
                  <th className="py-3 px-4">Account Type</th>
                  <th className="py-3 px-4">Country</th>
                  <th className="py-3 px-4">Plan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.users.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-3 px-4">
                      <p className="font-medium text-[#0B1F3A]">{u.displayName}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-700">{u.accountType}</td>
                    <td className="py-3 px-4 text-slate-700">{u.country}</td>
                    <td className="py-3 px-4 capitalize text-slate-700">{u.plan}</td>
                    <td className="py-3 px-4">{u.suspended ? 'Suspended' : 'Active'}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminToggleUserSuspended(u.uid, !u.suspended);
                          notify(u.suspended ? 'User restored.' : 'User suspended.', 'info');
                          void loadAll();
                        }}
                        className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        {u.suspended ? 'Restore' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'companies' && (
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            {data.companies.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No companies registered yet.</p>
            ) : (
              data.companies.map((c) => (
                <div key={c.companyId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#0B1F3A]">{c.name}</p>
                    <p className="text-xs text-slate-500">
                      {c.businessType} · {c.industry} · {c.country} · {c.verified ? 'Verified' : 'Unverified'} · {c.status}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateCompanyStatus(c.companyId, { verified: !c.verified });
                        void loadAll();
                      }}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded cursor-pointer"
                    >
                      {c.verified ? 'Unverify' : 'Verify'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateCompanyStatus(c.companyId, { featured: !c.featured });
                        void loadAll();
                      }}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded cursor-pointer"
                    >
                      {c.featured ? 'Unfeature' : 'Feature'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateCompanyStatus(c.companyId, { status: c.status === 'suspended' ? 'active' : 'suspended' });
                        void loadAll();
                      }}
                      className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded cursor-pointer"
                    >
                      {c.status === 'suspended' ? 'Activate' : 'Suspend'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'listings' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="px-4 py-3 bg-slate-50 text-xs font-semibold text-slate-700">Products ({data.products.length})</div>
              {data.products.map((p) => (
                <div key={p.productId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#0B1F3A]">{p.title}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {p.sellerName} · {formatMoney(p.price, p.currency, currency)} · {p.status}{p.featured ? ' · Featured' : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateProduct(p.productId, { featured: !p.featured });
                        void loadAll();
                      }}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded cursor-pointer"
                    >
                      {p.featured ? 'Unfeature' : 'Feature'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateProduct(p.productId, { status: p.status === 'active' ? 'flagged' : 'active' });
                        void loadAll();
                      }}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded cursor-pointer"
                    >
                      {p.status === 'active' ? 'Flag' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminDeleteListing('products', p.productId);
                        void loadAll();
                      }}
                      className="px-3 py-1.5 text-xs text-red-700 border border-red-200 rounded cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="px-4 py-3 bg-slate-50 text-xs font-semibold text-slate-700">Services ({data.services.length})</div>
              {data.services.map((s) => (
                <div key={s.serviceId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#0B1F3A]">{s.title}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {s.providerName} · {formatMoney(s.price, s.currency, currency)} · {s.status}{s.featured ? ' · Featured' : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateService(s.serviceId, { featured: !s.featured });
                        void loadAll();
                      }}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded cursor-pointer"
                    >
                      {s.featured ? 'Unfeature' : 'Feature'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminDeleteListing('services', s.serviceId);
                        void loadAll();
                      }}
                      className="px-3 py-1.5 text-xs text-red-700 border border-red-200 rounded cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'reports' && (
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            {data.reports.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No moderation reports submitted.</p>
            ) : (
              data.reports.map((rep) => (
                <div key={rep.reportId} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500 mb-1">
                      <span className="capitalize font-semibold text-[#0B1F3A]">{rep.reason}</span> · {rep.targetType} · Status: {rep.status}
                    </p>
                    <p className="text-sm font-semibold text-[#0B1F3A]">{rep.targetTitle || rep.targetId}</p>
                    <p className="text-sm text-slate-600 mt-1">{rep.details}</p>
                  </div>
                  {rep.status === 'open' && (
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminResolveReport(rep.reportId, 'resolved', 'Reviewed and resolved by admin.');
                          notify('Report marked resolved.', 'success');
                          void loadAll();
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded cursor-pointer"
                      >
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminResolveReport(rep.reportId, 'dismissed', 'No policy violation found.');
                          notify('Report dismissed.', 'info');
                          void loadAll();
                        }}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'payments' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="font-display text-lg font-bold text-[#0B1F3A] mb-2">Payment &amp; External Integrations</h2>
              <p className="text-sm text-slate-600 mb-4">
                Running in local development mode with simulated payments. No environment variables, API keys, or secrets are required right now; all gateways stay configurable for later production setup.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono tabular-nums pt-4 border-t border-slate-200">
                <div><span className="text-slate-500 block">Payment Mode</span><strong className="text-[#0B1F3A]">Simulated Local</strong></div>
                <div><span className="text-slate-500 block">Data Store</span><strong className="text-[#0B1F3A]">Local Browser</strong></div>
                <div><span className="text-slate-500 block">Supported Preview</span><strong className="text-[#0B1F3A]">UPI / GPay / Cards</strong></div>
                <div><span className="text-slate-500 block">Production Wiring</span><strong className="text-[#0B1F3A]">Configurable</strong></div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="px-4 py-3 bg-slate-50 text-xs font-semibold text-slate-700">Subscription Requests ({data.subscriptions.length})</div>
              {data.subscriptions.length === 0 ? (
                <p className="p-5 text-sm text-slate-500">No subscription intents recorded yet.</p>
              ) : (
                data.subscriptions.map((sub) => (
                  <div key={sub.subscriptionId} className="p-4 flex justify-between items-center text-sm">
                    <div>
                      <p className="font-semibold text-[#0B1F3A] capitalize">{sub.plan} ({sub.billingCycle})</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">User: {sub.userId} · {formatMoney(sub.amount, sub.currency, currency)}</p>
                    </div>
                    <span className="text-xs font-medium text-slate-700 capitalize">{sub.status.replace('_', ' ')}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
