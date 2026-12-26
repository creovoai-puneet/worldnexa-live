import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, Briefcase, CreditCard, FileText, LayoutDashboard, LogOut, MessageSquare, Package, Send, Shield, User } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CURRENCY_LIST, formatMoney } from '../lib/currencies';
import {
  fetchMyApplications,
  fetchMyBids,
  fetchMyListings,
  fetchMyNotifications,
  fetchMyOrders,
  fetchMySubscriptions,
  fetchMyThreads,
  fetchThreadMessages,
  markNotificationRead,
  replyToThread,
  updateApplicationStatus,
  updateBidStatus,
  updateOrderStatus,
  upsertUserOnboarding,
} from '../lib/dataService';
import { fetchVerifiedSubscriptionsApi, type VerifiedSubscriptionRecord } from '../lib/razorpayCheckout';
import type {
  Bid,
  Company,
  CurrencyCode,
  FreelanceProject,
  Job,
  JobApplication,
  MessageItem,
  MessageThread,
  NotificationItem,
  Order,
  Partnership,
  Product,
  Service,
  SubscriptionRecord,
} from '../lib/types';

type Tab = 'overview' | 'listings' | 'orders' | 'bids' | 'applications' | 'messages' | 'notifications' | 'billing' | 'profile';

export function DashboardPage() {
  const { user, profile, authReady, isAdmin, currency, navigate, signOutUser, refreshProfile, getIdToken, notify } = useApp();
  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(true);

  const [listings, setListings] = useState<{
    companies: Company[];
    products: Product[];
    services: Service[];
    jobs: Job[];
    projects: FreelanceProject[];
    partnerships: Partnership[];
  }>({ companies: [], products: [], services: [], jobs: [], projects: [], partnerships: [] });
  const [orders, setOrders] = useState<{ buying: Order[]; selling: Order[] }>({ buying: [], selling: [] });
  const [bids, setBids] = useState<{ sent: Bid[]; received: Bid[] }>({ sent: [], received: [] });
  const [applications, setApplications] = useState<{ applied: JobApplication[]; received: JobApplication[] }>({ applied: [], received: [] });
  const [threads, setThreads] = useState<MessageThread[]>([]);
  const [activeThread, setActiveThread] = useState<MessageThread | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [replyText, setReplyText] = useState('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [verifiedSubs, setVerifiedSubs] = useState<VerifiedSubscriptionRecord[]>([]);
  const [verifiedActiveSub, setVerifiedActiveSub] = useState<VerifiedSubscriptionRecord | null>(null);

  // Profile editor state
  const [editName, setEditName] = useState('');
  const [editCountry, setEditCountry] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCurrency, setEditCurrency] = useState<CurrencyCode>('USD');
  const [editBio, setEditBio] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const loadWorkspace = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [lst, ord, bds, apps, thrs, ntfs, subs] = await Promise.all([
        fetchMyListings(user.uid),
        fetchMyOrders(user.uid),
        fetchMyBids(user.uid),
        fetchMyApplications(user.uid),
        fetchMyThreads(user.uid),
        fetchMyNotifications(user.uid),
        fetchMySubscriptions(user.uid),
      ]);
      setListings(lst);
      setOrders(ord);
      setBids(bds);
      setApplications(apps);
      setThreads(thrs);
      setNotifications(ntfs);
      setSubscriptions(subs);

      // Load verified Neon PostgreSQL subscriptions using the exact same Firebase UID token.
      const idToken = await getIdToken();
      if (idToken) {
        try {
          const verified = await fetchVerifiedSubscriptionsApi(idToken);
          setVerifiedActiveSub(verified.activeSubscription);
          setVerifiedSubs(verified.subscriptions);
        } catch {
          // Leave existing local list intact if billing ledger endpoint is temporarily unavailable.
        }
      }
    } catch {
      notify('Some workspace records could not be loaded.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, getIdToken, notify]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    if (!profile) {
      navigate('/auth');
      return;
    }
    setEditName(profile.displayName);
    setEditCountry(profile.country);
    setEditPhone(profile.phone || '');
    setEditCurrency(profile.currency);
    setEditBio(profile.bio || '');
    void loadWorkspace();
  }, [authReady, user, profile, navigate, loadWorkspace]);

  const openThread = async (thread: MessageThread) => {
    setActiveThread(thread);
    try {
      setMessages(await fetchThreadMessages(thread.threadId));
    } catch {
      setMessages([]);
    }
  };

  const handleReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeThread || !user || !replyText.trim()) return;
    try {
      await replyToThread(activeThread.threadId, user.uid, profile?.displayName || user.displayName || 'Member', replyText);
      setReplyText('');
      setMessages(await fetchThreadMessages(activeThread.threadId));
      setThreads(await fetchMyThreads(user.uid));
    } catch {
      notify('Could not send reply.', 'error');
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    setSavingProfile(true);
    try {
      await upsertUserOnboarding(
        user.uid,
        {
          displayName: editName,
          email: profile.email,
          phone: editPhone,
          accountType: profile.accountType,
          country: editCountry,
          currency: editCurrency,
          bio: editBio,
          skills: profile.skills || [],
        },
        false
      );
      await refreshProfile();
      notify('Profile updated.', 'success');
    } catch {
      notify('Could not update profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  if (!authReady || !user || !profile) {
    return <div className="max-w-[1280px] mx-auto px-5 py-20 text-sm text-slate-500">Loading workspace...</div>;
  }

  const unreadCount = notifications.filter((n) => !n.read).length;
  const totalListings =
    listings.companies.length +
    listings.products.length +
    listings.services.length +
    listings.jobs.length +
    listings.projects.length +
    listings.partnerships.length;

  const navItems: Array<{ id: Tab; label: string; icon: typeof LayoutDashboard; count?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'listings', label: 'My Listings', icon: Package, count: totalListings },
    { id: 'orders', label: 'Orders', icon: FileText, count: orders.buying.length + orders.selling.length },
    { id: 'bids', label: 'Bids & Proposals', icon: Briefcase, count: bids.sent.length + bids.received.length },
    { id: 'applications', label: 'Applications', icon: FileText, count: applications.applied.length + applications.received.length },
    { id: 'messages', label: 'Messages', icon: MessageSquare, count: threads.length },
    { id: 'notifications', label: 'Notifications', icon: Bell, count: unreadCount },
    { id: 'billing', label: 'Billing & Plan', icon: CreditCard },
    { id: 'profile', label: 'Profile Settings', icon: User },
  ];

  return (
    <div className="bg-[#F6F8FB] min-h-[calc(100vh-4rem)]">
      <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-8">
        <div className="flex flex-col lg:flex-row gap-8">
          {/* Sidebar */}
          <aside className="w-full lg:w-60 shrink-0">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="pb-4 mb-3 border-b border-slate-200">
                <p className="font-display text-sm font-bold text-[#0B1F3A] truncate">{profile.displayName}</p>
                <p className="text-xs text-slate-500 capitalize">
                  {profile.accountType} · {profile.plan} plan
                </p>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer transition-colors ${
                        active ? 'bg-[#0B1F3A] text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && item.count > 0 && (
                        <span className={`font-mono text-xs tabular-nums ${active ? 'text-blue-200' : 'text-slate-400'}`}>
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => navigate('/admin')}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium text-blue-700 hover:bg-blue-50 cursor-pointer mt-2"
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    Admin Console
                  </button>
                )}
              </nav>
              <div className="pt-4 mt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </div>
          </aside>

          {/* Main Workspace Area */}
          <div className="flex-1 min-w-0">
            {loading ? (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500">Loading workspace data...</div>
            ) : tab === 'overview' ? (
              <div className="space-y-6">
                <div className="bg-white border border-slate-200 rounded-lg p-6">
                  <h1 className="font-display text-2xl font-bold text-[#0B1F3A] mb-1">Welcome back, {profile.displayName}</h1>
                  <p className="text-sm text-slate-600">
                    Manage your global listings, trade orders, freelance bids, hiring pipeline, and direct messages.
                  </p>
                  <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-6 pt-5 border-t border-slate-200">
                    <div>
                      <p className="text-xs text-slate-500">Active Listings</p>
                      <p className="font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums mt-1">{totalListings}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Orders</p>
                      <p className="font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums mt-1">{orders.buying.length + orders.selling.length}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Bids</p>
                      <p className="font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums mt-1">{bids.sent.length + bids.received.length}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Unread Alerts</p>
                      <p className="font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums mt-1">{unreadCount}</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-6">
                  <h2 className="font-display text-base font-bold text-[#0B1F3A] mb-4">Quick Publish &amp; Navigation</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {[
                      { label: 'Product Marketplace', route: '/products' as const },
                      { label: 'Services Directory', route: '/services' as const },
                      { label: 'Register Company', route: '/companies' as const },
                      { label: 'International Jobs', route: '/jobs' as const },
                      { label: 'Freelance Projects', route: '/projects' as const },
                      { label: 'Partnerships', route: '/partnerships' as const },
                    ].map((link) => (
                      <button
                        key={link.route}
                        type="button"
                        onClick={() => navigate(link.route)}
                        className="px-4 py-3 text-left text-sm font-medium border border-slate-200 rounded-md hover:bg-slate-50 text-[#0B1F3A] cursor-pointer"
                      >
                        {link.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : tab === 'listings' ? (
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
                <h1 className="font-display text-xl font-bold text-[#0B1F3A]">My Published Records</h1>
                {totalListings === 0 ? (
                  <p className="text-sm text-slate-600">You have not published any companies, products, services, jobs, projects, or partnerships yet.</p>
                ) : (
                  <div className="space-y-5 text-sm">
                    {listings.companies.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-[#0B1F3A] mb-2">Companies ({listings.companies.length})</h3>
                        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                          {listings.companies.map((c) => (
                            <li key={c.companyId} className="px-4 py-2.5 flex justify-between">
                              <span>{c.name} · {c.country}</span>
                              <span className="text-xs text-slate-500 capitalize">{c.verified ? 'Verified' : 'Pending Verification'}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {listings.products.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-[#0B1F3A] mb-2">Products ({listings.products.length})</h3>
                        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                          {listings.products.map((p) => (
                            <li key={p.productId} className="px-4 py-2.5 flex justify-between">
                              <span>{p.title}</span>
                              <span className="font-mono text-xs tabular-nums">{formatMoney(p.price, p.currency, currency)} · {p.status}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {listings.services.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-[#0B1F3A] mb-2">Services ({listings.services.length})</h3>
                        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                          {listings.services.map((s) => (
                            <li key={s.serviceId} className="px-4 py-2.5 flex justify-between">
                              <span>{s.title}</span>
                              <span className="font-mono text-xs tabular-nums">{formatMoney(s.price, s.currency, currency)} · {s.status}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {listings.jobs.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-[#0B1F3A] mb-2">Jobs ({listings.jobs.length})</h3>
                        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                          {listings.jobs.map((j) => (
                            <li key={j.jobId} className="px-4 py-2.5 flex justify-between">
                              <span>{j.title}</span>
                              <span className="text-xs text-slate-500 capitalize">{j.status}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {listings.projects.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-[#0B1F3A] mb-2">Projects ({listings.projects.length})</h3>
                        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                          {listings.projects.map((p) => (
                            <li key={p.projectId} className="px-4 py-2.5 flex justify-between">
                              <span>{p.title}</span>
                              <span className="text-xs text-slate-500 capitalize">{p.status}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {listings.partnerships.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-[#0B1F3A] mb-2">Partnerships ({listings.partnerships.length})</h3>
                        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                          {listings.partnerships.map((p) => (
                            <li key={p.partnershipId} className="px-4 py-2.5 flex justify-between">
                              <span>{p.title}</span>
                              <span className="text-xs text-slate-500 capitalize">{p.status}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : tab === 'orders' ? (
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
                <h1 className="font-display text-xl font-bold text-[#0B1F3A]">Orders &amp; Bookings</h1>
                <div>
                  <h2 className="text-sm font-semibold text-slate-700 mb-3">Orders You Placed ({orders.buying.length})</h2>
                  {orders.buying.length === 0 ? (
                    <p className="text-sm text-slate-500">No outgoing orders yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                      {orders.buying.map((ord) => (
                        <div key={ord.orderId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-[#0B1F3A]">{ord.itemTitle}</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              Qty {ord.quantity} · {formatMoney(ord.totalAmount, ord.currency, currency)} · Status: {ord.status.replace('_', ' ')}
                            </p>
                          </div>
                          {ord.status === 'pending_payment' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateOrderStatus(ord.orderId, 'cancelled');
                                notify('Order cancelled.', 'info');
                                void loadWorkspace();
                              }}
                              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-slate-700 mb-3">Incoming Sales Orders ({orders.selling.length})</h2>
                  {orders.selling.length === 0 ? (
                    <p className="text-sm text-slate-500">No incoming orders yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                      {orders.selling.map((ord) => (
                        <div key={ord.orderId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-[#0B1F3A]">{ord.itemTitle}</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              Buyer: {ord.buyerName} · Qty {ord.quantity} · {formatMoney(ord.totalAmount, ord.currency, currency)} · {ord.status.replace('_', ' ')}
                            </p>
                          </div>
                          {!['delivered', 'cancelled'].includes(ord.status) && (
                            <div className="flex gap-2">
                              {ord.status === 'pending_payment' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await updateOrderStatus(ord.orderId, 'confirmed');
                                    void loadWorkspace();
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium bg-blue-700 text-white rounded cursor-pointer"
                                >
                                  Confirm
                                </button>
                              )}
                              {ord.status === 'confirmed' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await updateOrderStatus(ord.orderId, 'shipped');
                                    void loadWorkspace();
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium bg-[#0B1F3A] text-white rounded cursor-pointer"
                                >
                                  Mark Shipped
                                </button>
                              )}
                              {ord.status === 'shipped' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await updateOrderStatus(ord.orderId, 'delivered');
                                    void loadWorkspace();
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded cursor-pointer"
                                >
                                  Mark Delivered
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : tab === 'bids' ? (
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
                <h1 className="font-display text-xl font-bold text-[#0B1F3A]">Freelance Bids &amp; Proposals</h1>
                <div>
                  <h2 className="text-sm font-semibold text-slate-700 mb-3">Proposals You Received ({bids.received.length})</h2>
                  {bids.received.length === 0 ? (
                    <p className="text-sm text-slate-500">No incoming bids on your projects yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                      {bids.received.map((bid) => (
                        <div key={bid.bidId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-[#0B1F3A]">{bid.projectTitle}</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              {bid.freelancerName} · {formatMoney(bid.amount, bid.currency, currency)} · {bid.deliveryDays} days · {bid.status}
                            </p>
                            <p className="text-xs text-slate-600 mt-1">{bid.proposal}</p>
                          </div>
                          {bid.status === 'pending' && (
                            <div className="flex gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  await updateBidStatus(bid.bidId, 'accepted', bid.projectId, bid.freelancerId);
                                  notify('Bid accepted and project awarded.', 'success');
                                  void loadWorkspace();
                                }}
                                className="px-3 py-1.5 text-xs font-medium bg-blue-700 text-white rounded cursor-pointer"
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await updateBidStatus(bid.bidId, 'rejected');
                                  void loadWorkspace();
                                }}
                                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-slate-700 mb-3">Bids You Submitted ({bids.sent.length})</h2>
                  {bids.sent.length === 0 ? (
                    <p className="text-sm text-slate-500">No outgoing bids yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                      {bids.sent.map((bid) => (
                        <div key={bid.bidId} className="p-4 flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-[#0B1F3A]">{bid.projectTitle}</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              {formatMoney(bid.amount, bid.currency, currency)} · {bid.deliveryDays} days · {bid.status}
                            </p>
                          </div>
                          {bid.status === 'pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateBidStatus(bid.bidId, 'withdrawn');
                                void loadWorkspace();
                              }}
                              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded cursor-pointer"
                            >
                              Withdraw
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : tab === 'applications' ? (
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
                <h1 className="font-display text-xl font-bold text-[#0B1F3A]">Job Applications</h1>
                <div>
                  <h2 className="text-sm font-semibold text-slate-700 mb-3">Candidates Received ({applications.received.length})</h2>
                  {applications.received.length === 0 ? (
                    <p className="text-sm text-slate-500">No applications received yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                      {applications.received.map((app) => (
                        <div key={app.applicationId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-[#0B1F3A]">{app.applicantName} — {app.jobTitle}</p>
                            <p className="text-xs text-slate-600 mt-1">{app.coverNote}</p>
                            <p className="text-xs text-slate-500 mt-1 capitalize">Status: {app.status}</p>
                          </div>
                          {!['rejected', 'hired'].includes(app.status) && (
                            <select
                              value={app.status}
                              onChange={async (e) => {
                                await updateApplicationStatus(app.applicationId, e.target.value as JobApplication['status']);
                                void loadWorkspace();
                              }}
                              className="border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white cursor-pointer"
                            >
                              <option value="submitted">Submitted</option>
                              <option value="shortlisted">Shortlisted</option>
                              <option value="interviewing">Interviewing</option>
                              <option value="hired">Hired</option>
                              <option value="rejected">Rejected</option>
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-700 mb-3">Roles You Applied To ({applications.applied.length})</h2>
                  {applications.applied.length === 0 ? (
                    <p className="text-sm text-slate-500">You have not applied to any roles yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                      {applications.applied.map((app) => (
                        <div key={app.applicationId} className="p-4 flex justify-between text-sm">
                          <span className="font-medium text-[#0B1F3A]">{app.jobTitle}</span>
                          <span className="text-xs text-slate-500 capitalize">{app.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : tab === 'messages' ? (
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-3 min-h-[460px]">
                <div className="border-r border-slate-200 p-4 space-y-2">
                  <h1 className="font-display text-base font-bold text-[#0B1F3A] mb-3">Conversations</h1>
                  {threads.length === 0 ? (
                    <p className="text-xs text-slate-500">No messages yet. Start an inquiry from any product, service, company, or partnership.</p>
                  ) : (
                    threads.map((t) => (
                      <button
                        key={t.threadId}
                        type="button"
                        onClick={() => void openThread(t)}
                        className={`w-full text-left p-3 rounded-md cursor-pointer border ${
                          activeThread?.threadId === t.threadId ? 'bg-[#F6F8FB] border-blue-700' : 'border-transparent hover:bg-slate-50'
                        }`}
                      >
                        <p className="text-xs font-semibold text-[#0B1F3A] truncate">{t.subject}</p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">{t.lastMessage}</p>
                      </button>
                    ))
                  )}
                </div>
                <div className="md:col-span-2 flex flex-col">
                  {!activeThread ? (
                    <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
                      Select a conversation to view messages.
                    </div>
                  ) : (
                    <>
                      <div className="p-4 border-b border-slate-200">
                        <p className="font-display text-sm font-bold text-[#0B1F3A]">{activeThread.subject}</p>
                        <p className="text-xs text-slate-500 capitalize">{activeThread.relatedType}</p>
                      </div>
                      <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[340px]">
                        {messages.map((m) => (
                          <div
                            key={m.messageId}
                            className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm ${
                              m.senderId === user.uid ? 'ml-auto bg-[#0B1F3A] text-white' : 'bg-slate-100 text-slate-800'
                            }`}
                          >
                            <p className={`text-[11px] mb-1 ${m.senderId === user.uid ? 'text-blue-200' : 'text-slate-500'}`}>
                              {m.senderName}
                            </p>
                            <p>{m.body}</p>
                          </div>
                        ))}
                      </div>
                      <form onSubmit={handleReply} className="p-3 border-t border-slate-200 flex gap-2">
                        <input
                          type="text"
                          required
                          maxLength={2000}
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Write a reply..."
                          className="flex-1 border border-slate-300 rounded-md px-3 py-2 text-sm"
                        />
                        <button type="submit" className="px-4 py-2 bg-blue-700 text-white rounded-md text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer">
                          <Send className="w-4 h-4" />
                          Send
                        </button>
                      </form>
                    </>
                  )}
                </div>
              </div>
            ) : tab === 'notifications' ? (
              <div className="bg-white border border-slate-200 rounded-lg p-6">
                <h1 className="font-display text-xl font-bold text-[#0B1F3A] mb-4">Notifications</h1>
                {notifications.length === 0 ? (
                  <p className="text-sm text-slate-500">No notifications yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {notifications.map((n) => (
                      <div key={n.notificationId} className="py-3.5 flex items-start justify-between gap-4">
                        <div>
                          <p className={`text-sm ${n.read ? 'text-slate-700' : 'font-semibold text-[#0B1F3A]'}`}>{n.title}</p>
                          <p className="text-xs text-slate-500 mt-0.5">{n.body}</p>
                        </div>
                        {!n.read && (
                          <button
                            type="button"
                            onClick={async () => {
                              await markNotificationRead(n.notificationId);
                              void loadWorkspace();
                            }}
                            className="text-xs font-medium text-blue-700 hover:underline shrink-0 cursor-pointer"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : tab === 'billing' ? (
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-xl font-bold text-[#0B1F3A]">Plan &amp; Billing Status</h1>
                    <p className="text-sm text-slate-600 capitalize">
                      Verified tier: {verifiedActiveSub ? verifiedActiveSub.plan : profile.plan}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/pricing')}
                    className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer"
                  >
                    Compare Plans
                  </button>
                </div>
                {verifiedSubs.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Verified Razorpay Subscriptions (PostgreSQL)</p>
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                      {verifiedSubs.map((sub) => (
                        <div key={sub.subscriptionId} className="p-4 flex justify-between items-center text-sm">
                          <div>
                            <p className="font-semibold text-[#0B1F3A] capitalize">{sub.plan} ({sub.billingCycle})</p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              {formatMoney(sub.expectedAmountSubunit / 100, sub.currency as CurrencyCode, currency)} · Razorpay
                            </p>
                          </div>
                          <span className={`text-xs font-medium capitalize ${sub.status === 'active' ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {sub.status.replace('_', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {verifiedSubs.length === 0 && subscriptions.length === 0 ? (
                  <p className="text-sm text-slate-500">No verified or pending subscriptions on file for this Firebase account.</p>
                ) : subscriptions.length > 0 ? (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                    {subscriptions.map((sub) => (
                      <div key={sub.subscriptionId} className="p-4 flex justify-between items-center text-sm">
                        <div>
                          <p className="font-semibold text-[#0B1F3A] capitalize">{sub.plan} ({sub.billingCycle})</p>
                          <p className="text-xs text-slate-500 font-mono tabular-nums">{formatMoney(sub.amount, sub.currency, currency)} · Razorpay</p>
                        </div>
                        <span className="text-xs font-medium text-slate-700 capitalize">{sub.status.replace('_', ' ')}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-lg p-6">
                <h1 className="font-display text-xl font-bold text-[#0B1F3A] mb-5">Profile Settings</h1>
                <form onSubmit={handleSaveProfile} className="space-y-4 max-w-xl">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Display Name</label>
                    <input required minLength={2} maxLength={80} value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Country</label>
                      <input required maxLength={80} value={editCountry} onChange={(e) => setEditCountry(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Default Currency</label>
                      <select value={editCurrency} onChange={(e) => setEditCurrency(e.target.value as CurrencyCode)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white">
                        {CURRENCY_LIST.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Business Phone (Private)</label>
                    <input maxLength={32} value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Bio</label>
                    <textarea rows={4} maxLength={1000} value={editBio} onChange={(e) => setEditBio(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                  </div>
                  <button type="submit" disabled={savingProfile} className="px-5 py-2 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md cursor-pointer disabled:opacity-60">
                    {savingProfile ? 'Saving...' : 'Save Changes'}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
