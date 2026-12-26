import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Flag, MessageSquare, Plus, Search, Star, X } from 'lucide-react';
import { ReviewAndReportModal, type ModalAction } from '../components/ReviewAndReportModal';
import { SafeImage } from '../components/SafeImage';
import { useApp } from '../context/AppContext';
import { IMAGE_KEY_OPTIONS, resolveImageSrc } from '../lib/assets';
import { CURRENCY_LIST, formatMoney } from '../lib/currencies';
import { createOrder, createService, fetchServices, validateListingOnServer } from '../lib/dataService';
import type { CurrencyCode, Service } from '../lib/types';

export function ServicesPage() {
  const { user, profile, currency, searchQuery, setSearchQuery, notify, navigate } = useApp();
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [billingFilter, setBillingFilter] = useState<'all' | Service['billingModel']>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [modalAction, setModalAction] = useState<ModalAction | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Legal & Compliance');
  const [price, setPrice] = useState('');
  const [itemCurrency, setItemCurrency] = useState<CurrencyCode>(currency);
  const [billingModel, setBillingModel] = useState<Service['billingModel']>('fixed');
  const [deliveryDays, setDeliveryDays] = useState('14');
  const [location, setLocation] = useState('Global / Remote');
  const [imageKey, setImageKey] = useState('advisory');
  const [description, setDescription] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      setServices(await fetchServices(50));
    } catch {
      notify('Unable to load services.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((s) => {
      const okBilling = billingFilter === 'all' || s.billingModel === billingFilter;
      const okQ =
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.providerName.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q);
      return okBilling && okQ;
    });
  }, [services, billingFilter, searchQuery]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/auth');
      return;
    }
    setSubmitting(true);
    try {
      const check = await validateListingOnServer({ title, description, price: Number(price), currency: itemCurrency });
      if (!check.valid) {
        notify(check.errors?.[0] || 'Service failed validation.', 'error');
        setSubmitting(false);
        return;
      }
      await createService(user.uid, {
        providerName: profile?.displayName || user.displayName || 'Provider',
        companyId: profile?.companyId || '',
        title,
        category,
        description,
        price: Number(price),
        currency: itemCurrency,
        billingModel,
        deliveryDays: Number(deliveryDays),
        location,
        imageKey,
      });
      notify('Service listing published.', 'success');
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setPrice('');
      await loadData();
    } catch {
      notify('Could not publish service.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBook = async (srv: Service) => {
    if (!user) {
      notify('Please sign in to book a service.', 'info');
      navigate('/auth');
      return;
    }
    if (srv.providerId === user.uid) {
      notify('You cannot book your own service.', 'error');
      return;
    }
    try {
      await createOrder(user.uid, profile?.displayName || user.displayName || 'Client', {
        sellerId: srv.providerId,
        itemType: 'service',
        itemId: srv.serviceId,
        itemTitle: srv.title,
        quantity: 1,
        unitPrice: srv.price,
        currency: srv.currency,
        shippingNote: `Billing model: ${srv.billingModel}, Est. ${srv.deliveryDays} days`,
        paymentProvider: 'invoice_request',
      });
      notify('Service booking request sent to provider.', 'success');
    } catch {
      notify('Unable to create booking request.', 'error');
    }
  };

  return (
    <div className="bg-white">
      <div className="border-b border-slate-200 bg-[#F6F8FB]">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-1.5">Services Marketplace</p>
              <h1 className="font-display text-3xl font-bold text-[#0B1F3A]">Global Business &amp; Technical Services</h1>
              <p className="text-sm text-slate-600 mt-1.5">
                Hire vetted corporate advisors, engineering partners, compliance firms, and logistics experts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (user ? setShowCreate(true) : navigate('/auth'))}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Offer Service
            </button>
          </div>

          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search services or providers..."
                className="w-full bg-white border border-slate-300 rounded-md pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['all', 'fixed', 'hourly', 'monthly'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setBillingFilter(m)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    billingFilter === m ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  {m === 'all' ? 'All Models' : m}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-12">
        {loading ? (
          <p className="text-sm text-slate-500">Loading services...</p>
        ) : filtered.length === 0 ? (
          <div className="border border-slate-200 rounded-lg p-12 text-center bg-[#F6F8FB]">
            <h2 className="font-display text-xl font-semibold text-[#0B1F3A] mb-2">No service listings available yet</h2>
            <p className="text-sm text-slate-600 mb-6">Offer a specialized service to reach global clients.</p>
            <button type="button" onClick={() => (user ? setShowCreate(true) : navigate('/auth'))} className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
              Publish First Service
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {filtered.map((srv) => (
              <article key={srv.serviceId} className="border border-slate-200 rounded-lg overflow-hidden bg-white flex flex-col">
                <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                  <SafeImage src={resolveImageSrc(srv.imageKey)} alt={srv.title} className="w-full h-full object-cover" fallbackLabel={srv.category} />
                </div>
                <div className="p-5 flex-1 flex flex-col">
                  <p className="text-xs text-slate-500 mb-1.5">
                    {srv.category} <span aria-hidden="true">·</span> {srv.location}
                  </p>
                  <h2 className="font-display text-base font-semibold text-[#0B1F3A] mb-1">{srv.title}</h2>
                  <p className="text-xs text-slate-500 mb-3">By {srv.providerName}</p>
                  <p className="text-sm text-slate-600 leading-relaxed line-clamp-3 mb-4 flex-1">{srv.description}</p>
                  <div className="pt-3 border-t border-slate-100 mb-4 flex items-baseline justify-between">
                    <span className="font-mono text-base font-bold text-[#0B1F3A] tabular-nums">
                      {formatMoney(srv.price, srv.currency, currency)}
                      <span className="text-xs font-normal text-slate-500"> / {srv.billingModel}</span>
                    </span>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">{srv.deliveryDays} days</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => void handleBook(srv)} className="flex-1 py-2 px-3 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 cursor-pointer">
                      Book Service
                    </button>
                    <button
                      type="button"
                      aria-label="Message provider"
                      onClick={() =>
                        setModalAction({
                          mode: 'message',
                          targetType: 'service',
                          targetId: srv.serviceId,
                          targetTitle: srv.title,
                          recipientId: srv.providerId,
                          recipientName: srv.providerName,
                          threadType: 'service',
                        })
                      }
                      className="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Review service"
                      onClick={() =>
                        setModalAction({
                          mode: 'review',
                          targetType: 'service',
                          reviewTargetType: 'service',
                          targetId: srv.serviceId,
                          targetTitle: srv.title,
                        })
                      }
                      className="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Star className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Report service"
                      onClick={() =>
                        setModalAction({
                          mode: 'report',
                          targetType: 'service',
                          targetId: srv.serviceId,
                          targetTitle: srv.title,
                        })
                      }
                      className="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl p-6 my-8">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-xl font-bold text-[#0B1F3A]">Offer a Business Service</h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Service Title</label>
                <input required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
                  <input required maxLength={60} value={category} onChange={(e) => setCategory(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Delivery Region</label>
                  <input required maxLength={80} value={location} onChange={(e) => setLocation(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Rate</label>
                  <input required type="number" min="1" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Currency</label>
                  <select value={itemCurrency} onChange={(e) => setItemCurrency(e.target.value as CurrencyCode)} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm bg-white">
                    {CURRENCY_LIST.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Billing</label>
                  <select value={billingModel} onChange={(e) => setBillingModel(e.target.value as Service['billingModel'])} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm bg-white">
                    <option value="fixed">Fixed</option>
                    <option value="hourly">Hourly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Days</label>
                  <input required type="number" min="1" max="365" value={deliveryDays} onChange={(e) => setDeliveryDays(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Visual</label>
                <select value={imageKey} onChange={(e) => setImageKey(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white">
                  {IMAGE_KEY_OPTIONS.map((opt) => <option key={opt.key} value={opt.key}>{opt.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Scope &amp; Deliverables</label>
                <textarea required minLength={10} maxLength={2400} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
                  {submitting ? 'Publishing...' : 'Publish Service'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ReviewAndReportModal action={modalAction} onClose={() => setModalAction(null)} />
    </div>
  );
}
