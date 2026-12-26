import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Flag, MessageSquare, Plus, Search, X } from 'lucide-react';
import { ReviewAndReportModal, type ModalAction } from '../components/ReviewAndReportModal';
import { SafeImage } from '../components/SafeImage';
import { useApp } from '../context/AppContext';
import { resolveImageSrc } from '../lib/assets';
import { CURRENCY_LIST } from '../lib/currencies';
import { createPartnership, fetchPartnerships, validateListingOnServer } from '../lib/dataService';
import type { CurrencyCode, Partnership, PartnershipType } from '../lib/types';

export function PartnershipsPage() {
  const { user, profile, currency, searchQuery, setSearchQuery, notify, navigate } = useApp();
  const [items, setItems] = useState<Partnership[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | PartnershipType>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [modalAction, setModalAction] = useState<ModalAction | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [partnershipType, setPartnershipType] = useState<PartnershipType>('distribution');
  const [region, setRegion] = useState('');
  const [investmentRange, setInvestmentRange] = useState('$100K – $500K');
  const [itemCurrency, setItemCurrency] = useState<CurrencyCode>(currency);
  const [description, setDescription] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await fetchPartnerships(50));
    } catch {
      notify('Unable to load partnership opportunities.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const okType = typeFilter === 'all' || item.partnershipType === typeFilter;
      const okQ =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.companyName.toLowerCase().includes(q) ||
        item.region.toLowerCase().includes(q);
      return okType && okQ;
    });
  }, [items, typeFilter, searchQuery]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/auth');
      return;
    }
    setSubmitting(true);
    try {
      const check = await validateListingOnServer({ title, description });
      if (!check.valid) {
        notify(check.errors?.[0] || 'Opportunity failed validation.', 'error');
        setSubmitting(false);
        return;
      }
      await createPartnership(user.uid, {
        companyId: profile?.companyId || '',
        companyName: companyName || profile?.displayName || 'Company',
        title,
        partnershipType,
        region,
        investmentRange,
        currency: itemCurrency,
        description,
        imageKey: 'cargo',
      });
      notify('Partnership opportunity published.', 'success');
      setShowCreate(false);
      setTitle('');
      setDescription('');
      await loadData();
    } catch {
      notify('Could not publish opportunity.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white">
      <div className="border-b border-slate-200 bg-[#F6F8FB]">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-1.5">Business Partnerships</p>
              <h1 className="font-display text-3xl font-bold text-[#0B1F3A]">Joint Ventures, Distribution &amp; Alliances</h1>
              <p className="text-sm text-slate-600 mt-1.5">
                Connect with regional distributors, OEM/ODM manufacturing partners, and co-investment opportunities.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (user ? setShowCreate(true) : navigate('/auth'))}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Post Opportunity
            </button>
          </div>
          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search regions, companies, or briefs..." className="w-full bg-white border border-slate-300 rounded-md pl-9 pr-3 py-2 text-sm" />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | PartnershipType)}
              className="bg-white border border-slate-300 rounded-md px-3 py-2 text-sm cursor-pointer"
            >
              <option value="all">All Partnership Types</option>
              <option value="joint-venture">Joint Venture</option>
              <option value="distribution">Distribution</option>
              <option value="oem-odm">OEM / ODM</option>
              <option value="investment">Investment</option>
              <option value="strategic-alliance">Strategic Alliance</option>
            </select>
          </div>
        </div>
      </div>

      <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-12">
        {loading ? (
          <p className="text-sm text-slate-500">Loading opportunities...</p>
        ) : filtered.length === 0 ? (
          <div className="border border-slate-200 rounded-lg p-12 text-center bg-[#F6F8FB]">
            <h2 className="font-display text-xl font-semibold text-[#0B1F3A] mb-2">No partnership briefs posted yet</h2>
            <p className="text-sm text-slate-600 mb-6">Publish a regional expansion or joint-venture opportunity.</p>
            <button type="button" onClick={() => (user ? setShowCreate(true) : navigate('/auth'))} className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
              Post First Opportunity
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {filtered.map((item) => (
              <article key={item.partnershipId} className="border border-slate-200 rounded-lg overflow-hidden bg-white flex flex-col">
                <div className="aspect-[16/9] bg-slate-100 overflow-hidden">
                  <SafeImage src={resolveImageSrc(item.imageKey)} alt={item.title} className="w-full h-full object-cover" fallbackLabel={item.region} />
                </div>
                <div className="p-6 flex-1 flex flex-col">
                  <p className="text-xs text-slate-500 mb-1.5">
                    <span className="capitalize">{item.partnershipType.replace('-', ' ')}</span> <span aria-hidden="true">·</span> {item.region} <span aria-hidden="true">·</span> {item.companyName}
                  </p>
                  <h2 className="font-display text-lg font-bold text-[#0B1F3A] mb-2">{item.title}</h2>
                  <p className="text-sm text-slate-600 leading-relaxed mb-4 flex-1">{item.description}</p>
                  <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                    <span className="font-mono text-sm font-semibold text-[#0B1F3A] tabular-nums">
                      Target: {item.investmentRange} ({item.currency})
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setModalAction({
                            mode: 'message',
                            targetType: 'partnership',
                            targetId: item.partnershipId,
                            targetTitle: item.title,
                            recipientId: item.ownerId,
                            recipientName: item.companyName,
                            threadType: 'partnership',
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Inquire
                      </button>
                      <button
                        type="button"
                        aria-label="Report partnership"
                        onClick={() => setModalAction({ mode: 'report', targetType: 'partnership', targetId: item.partnershipId, targetTitle: item.title })}
                        className="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                    </div>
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
              <h2 className="font-display text-xl font-bold text-[#0B1F3A]">Post Partnership Opportunity</h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Opportunity Title</label>
                <input required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Company Name</label>
                  <input required minLength={2} maxLength={120} value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Type</label>
                  <select value={partnershipType} onChange={(e) => setPartnershipType(e.target.value as PartnershipType)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white">
                    <option value="distribution">Distribution</option>
                    <option value="joint-venture">Joint Venture</option>
                    <option value="oem-odm">OEM / ODM</option>
                    <option value="investment">Investment</option>
                    <option value="strategic-alliance">Strategic Alliance</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Target Region</label>
                  <input required maxLength={100} value={region} onChange={(e) => setRegion(e.target.value)} placeholder="e.g., MENA, APAC, EU" className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Investment / Volume</label>
                  <input required maxLength={80} value={investmentRange} onChange={(e) => setInvestmentRange(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Currency</label>
                  <select value={itemCurrency} onChange={(e) => setItemCurrency(e.target.value as CurrencyCode)} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm bg-white">
                    {CURRENCY_LIST.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Partnership Brief</label>
                <textarea required minLength={10} maxLength={2400} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
                  {submitting ? 'Publishing...' : 'Publish Brief'}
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
