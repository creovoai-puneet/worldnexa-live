import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Flag, Plus, Search, X } from 'lucide-react';
import { ReviewAndReportModal, type ModalAction } from '../components/ReviewAndReportModal';
import { useApp } from '../context/AppContext';
import { CURRENCY_LIST, formatMoney } from '../lib/currencies';
import { createProject, fetchProjects, submitBid, validateListingOnServer } from '../lib/dataService';
import type { CurrencyCode, FreelanceProject } from '../lib/types';

export function ProjectsPage() {
  const { user, profile, currency, searchQuery, setSearchQuery, notify, navigate } = useApp();
  const [projects, setProjects] = useState<FreelanceProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'awarded'>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [bidTarget, setBidTarget] = useState<FreelanceProject | null>(null);
  const [bidAmount, setBidAmount] = useState('');
  const [bidDays, setBidDays] = useState('14');
  const [bidProposal, setBidProposal] = useState('');
  const [modalAction, setModalAction] = useState<ModalAction | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Engineering & CAD');
  const [budgetMin, setBudgetMin] = useState('2000');
  const [budgetMax, setBudgetMax] = useState('5000');
  const [itemCurrency, setItemCurrency] = useState<CurrencyCode>(currency);
  const [deadline, setDeadline] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [description, setDescription] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      setProjects(await fetchProjects(50));
    } catch {
      notify('Unable to load freelance projects.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      const okStatus = statusFilter === 'all' || p.status === statusFilter;
      const okQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return okStatus && okQ;
    });
  }, [projects, statusFilter, searchQuery]);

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
        notify(check.errors?.[0] || 'Project failed validation.', 'error');
        setSubmitting(false);
        return;
      }
      await createProject(user.uid, {
        clientName: profile?.displayName || user.displayName || 'Client',
        title,
        category,
        description,
        budgetMin: Number(budgetMin),
        budgetMax: Number(budgetMax),
        currency: itemCurrency,
        deadline,
        skills: skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 10),
      });
      notify('Freelance project published for bidding.', 'success');
      setShowCreate(false);
      setTitle('');
      setDescription('');
      await loadData();
    } catch {
      notify('Could not publish project.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitBid = async (e: FormEvent) => {
    e.preventDefault();
    if (!bidTarget) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    if (bidTarget.clientId === user.uid) {
      notify('You cannot bid on your own project.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await submitBid(
        user.uid,
        profile?.displayName || user.displayName || 'Freelancer',
        bidTarget,
        Number(bidAmount),
        Number(bidDays),
        bidProposal
      );
      notify('Bid submitted to client. Track updates inside your Workspace.', 'success');
      setBidTarget(null);
      setBidAmount('');
      setBidProposal('');
    } catch {
      notify('Could not submit bid. Confirm the project is still open.', 'error');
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
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-1.5">Freelance Projects &amp; Bidding</p>
              <h1 className="font-display text-3xl font-bold text-[#0B1F3A]">Scoped Projects &amp; Specialist Proposals</h1>
              <p className="text-sm text-slate-600 mt-1.5">
                Clients publish deliverable-based scopes; independent specialists compete with structured bids.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (user ? setShowCreate(true) : navigate('/auth'))}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Post Project
            </button>
          </div>
          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search projects or skills..." className="w-full bg-white border border-slate-300 rounded-md pl-9 pr-3 py-2 text-sm" />
            </div>
            <div className="flex items-center gap-1.5">
              {(['all', 'open', 'awarded'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    statusFilter === s ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-12">
        {loading ? (
          <p className="text-sm text-slate-500">Loading projects...</p>
        ) : filtered.length === 0 ? (
          <div className="border border-slate-200 rounded-lg p-12 text-center bg-[#F6F8FB]">
            <h2 className="font-display text-xl font-semibold text-[#0B1F3A] mb-2">No freelance projects found</h2>
            <p className="text-sm text-slate-600 mb-6">Post a scoped brief to receive competitive freelancer bids.</p>
            <button type="button" onClick={() => (user ? setShowCreate(true) : navigate('/auth'))} className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
              Post First Project
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
            {filtered.map((prj) => (
              <article key={prj.projectId} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-slate-500 mb-1.5">
                    {prj.category} <span aria-hidden="true">·</span> Posted by {prj.clientName} <span aria-hidden="true">·</span> Status: <span className="capitalize font-medium text-[#0B1F3A]">{prj.status}</span>
                    {prj.deadline ? (
                      <>
                        {' '}
                        <span aria-hidden="true">·</span> Due {prj.deadline}
                      </>
                    ) : null}
                  </p>
                  <h2 className="font-display text-lg font-bold text-[#0B1F3A] mb-2">{prj.title}</h2>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-3xl mb-2">{prj.description}</p>
                  <p className="text-xs text-slate-500">
                    {(prj.skills || []).join(' · ')}
                  </p>
                  <p className="font-mono text-sm font-semibold text-[#0B1F3A] tabular-nums mt-2">
                    Budget: {formatMoney(prj.budgetMin, prj.currency, currency)} – {formatMoney(prj.budgetMax, prj.currency, currency)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={prj.status !== 'open'}
                    onClick={() => {
                      setBidTarget(prj);
                      setBidAmount(String(prj.budgetMin));
                    }}
                    className="px-5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:bg-slate-300 whitespace-nowrap cursor-pointer"
                  >
                    {prj.status === 'open' ? 'Submit Bid' : 'Bidding Closed'}
                  </button>
                  <button
                    type="button"
                    aria-label="Report project"
                    onClick={() => setModalAction({ mode: 'report', targetType: 'project', targetId: prj.projectId, targetTitle: prj.title })}
                    className="p-2 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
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
              <h2 className="font-display text-xl font-bold text-[#0B1F3A]">Post Freelance Project</h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Project Title</label>
                <input required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
                  <input required maxLength={60} value={category} onChange={(e) => setCategory(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Target Deadline</label>
                  <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Budget Min</label>
                  <input required type="number" min="1" value={budgetMin} onChange={(e) => setBudgetMin(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Budget Max</label>
                  <input required type="number" min="1" value={budgetMax} onChange={(e) => setBudgetMax(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Currency</label>
                  <select value={itemCurrency} onChange={(e) => setItemCurrency(e.target.value as CurrencyCode)} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm bg-white">
                    {CURRENCY_LIST.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Required Skills (Comma-separated)</label>
                <input value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="AutoCAD, TypeScript, Financial Modeling" className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Project Brief</label>
                <textarea required minLength={10} maxLength={2400} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
                  {submitting ? 'Publishing...' : 'Publish Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {bidTarget && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-xs font-medium text-blue-700">Submit Proposal</p>
                <h2 className="font-display text-lg font-bold text-[#0B1F3A]">{bidTarget.title}</h2>
              </div>
              <button type="button" onClick={() => setBidTarget(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSubmitBid} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Bid ({bidTarget.currency})</label>
                  <input required type="number" min="1" value={bidAmount} onChange={(e) => setBidAmount(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm font-mono tabular-nums" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Delivery (Days)</label>
                  <input required type="number" min="1" max="730" value={bidDays} onChange={(e) => setBidDays(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm font-mono tabular-nums" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Proposal Scope</label>
                <textarea required minLength={10} maxLength={2000} rows={4} value={bidProposal} onChange={(e) => setBidProposal(e.target.value)} placeholder="Outline approach, milestones, and relevant prior deliveries..." className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <button type="submit" disabled={submitting} className="w-full py-2.5 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
                {submitting ? 'Submitting...' : 'Submit Bid'}
              </button>
            </form>
          </div>
        </div>
      )}

      <ReviewAndReportModal action={modalAction} onClose={() => setModalAction(null)} />
    </div>
  );
}
