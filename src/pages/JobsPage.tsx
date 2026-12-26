import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Flag, Plus, Search, X } from 'lucide-react';
import { ReviewAndReportModal, type ModalAction } from '../components/ReviewAndReportModal';
import { useApp } from '../context/AppContext';
import { CURRENCY_LIST, formatMoney } from '../lib/currencies';
import { applyToJob, createJob, fetchJobs, validateListingOnServer } from '../lib/dataService';
import type { CurrencyCode, Job } from '../lib/types';

export function JobsPage() {
  const { user, profile, currency, searchQuery, setSearchQuery, notify, navigate } = useApp();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [remoteFilter, setRemoteFilter] = useState<'all' | Job['remoteType']>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [applyTarget, setApplyTarget] = useState<Job | null>(null);
  const [coverNote, setCoverNote] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [modalAction, setModalAction] = useState<ModalAction | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [location, setLocation] = useState('');
  const [remoteType, setRemoteType] = useState<Job['remoteType']>('hybrid');
  const [employmentType, setEmploymentType] = useState<Job['employmentType']>('full-time');
  const [salaryMin, setSalaryMin] = useState('60000');
  const [salaryMax, setSalaryMax] = useState('95000');
  const [itemCurrency, setItemCurrency] = useState<CurrencyCode>(currency);
  const [description, setDescription] = useState('');
  const [requirements, setRequirements] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      setJobs(await fetchJobs(50));
    } catch {
      notify('Unable to load job postings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      const okRemote = remoteFilter === 'all' || job.remoteType === remoteFilter;
      const okQ =
        !q ||
        job.title.toLowerCase().includes(q) ||
        job.companyName.toLowerCase().includes(q) ||
        job.location.toLowerCase().includes(q) ||
        job.department.toLowerCase().includes(q);
      return okRemote && okQ;
    });
  }, [jobs, remoteFilter, searchQuery]);

  const handleCreateJob = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/auth');
      return;
    }
    setSubmitting(true);
    try {
      const check = await validateListingOnServer({ title, description });
      if (!check.valid) {
        notify(check.errors?.[0] || 'Job posting failed validation.', 'error');
        setSubmitting(false);
        return;
      }
      await createJob(user.uid, {
        companyId: profile?.companyId || '',
        companyName: companyName || profile?.displayName || 'Employer',
        title,
        department,
        location,
        remoteType,
        employmentType,
        salaryMin: Number(salaryMin),
        salaryMax: Number(salaryMax),
        currency: itemCurrency,
        description,
        requirements,
      });
      notify('International job posted.', 'success');
      setShowCreate(false);
      setTitle('');
      setDescription('');
      await loadData();
    } catch {
      notify('Could not post job opening.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApply = async (e: FormEvent) => {
    e.preventDefault();
    if (!applyTarget) return;
    if (!user) {
      navigate('/auth');
      return;
    }
    if (applyTarget.employerId === user.uid) {
      notify('You cannot apply to your own posting.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await applyToJob(user.uid, profile?.displayName || user.displayName || 'Candidate', applyTarget, coverNote, portfolioUrl);
      notify('Application submitted. Track status in your Workspace.', 'success');
      setApplyTarget(null);
      setCoverNote('');
      setPortfolioUrl('');
    } catch {
      notify('Could not submit application.', 'error');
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
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-1.5">International Recruitment</p>
              <h1 className="font-display text-3xl font-bold text-[#0B1F3A]">Global Jobs &amp; Careers</h1>
              <p className="text-sm text-slate-600 mt-1.5">
                Explore cross-border roles across engineering, supply chain, finance, trade, and leadership.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (user ? setShowCreate(true) : navigate('/auth'))}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Post Job
            </button>
          </div>

          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search job title, company, or city..."
                className="w-full bg-white border border-slate-300 rounded-md pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['all', 'remote', 'hybrid', 'onsite'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRemoteFilter(r)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    remoteFilter === r ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  {r === 'all' ? 'All Modes' : r}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-12">
        {loading ? (
          <p className="text-sm text-slate-500">Loading openings...</p>
        ) : filtered.length === 0 ? (
          <div className="border border-slate-200 rounded-lg p-12 text-center bg-[#F6F8FB]">
            <h2 className="font-display text-xl font-semibold text-[#0B1F3A] mb-2">No open roles found</h2>
            <p className="text-sm text-slate-600 mb-6">Post an international opening to connect with qualified candidates.</p>
            <button type="button" onClick={() => (user ? setShowCreate(true) : navigate('/auth'))} className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
              Post First Job
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
            {filtered.map((job) => (
              <article key={job.jobId} className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-slate-500 mb-1.5">
                    {job.companyName} <span aria-hidden="true">·</span> {job.department} <span aria-hidden="true">·</span> {job.location} <span aria-hidden="true">·</span> <span className="capitalize">{job.remoteType}</span> <span aria-hidden="true">·</span> <span className="capitalize">{job.employmentType}</span>
                  </p>
                  <h2 className="font-display text-lg font-bold text-[#0B1F3A] mb-2">{job.title}</h2>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-3xl mb-2">{job.description}</p>
                  <p className="font-mono text-sm font-semibold text-[#0B1F3A] tabular-nums">
                    {formatMoney(job.salaryMin, job.currency, currency)} – {formatMoney(job.salaryMax, job.currency, currency)} / year
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setApplyTarget(job)}
                    className="px-5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 whitespace-nowrap cursor-pointer"
                  >
                    Apply Now
                  </button>
                  <button
                    type="button"
                    aria-label="Report job"
                    onClick={() =>
                      setModalAction({
                        mode: 'report',
                        targetType: 'job',
                        targetId: job.jobId,
                        targetTitle: job.title,
                      })
                    }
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

      {/* Create Job Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl p-6 my-8">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-xl font-bold text-[#0B1F3A]">Post International Job</h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateJob} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Job Title</label>
                  <input required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Company Name</label>
                  <input required minLength={2} maxLength={120} value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Department</label>
                  <input required maxLength={80} value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Location</label>
                  <input required maxLength={100} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g., Dubai, Berlin, Singapore" className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Work Mode</label>
                  <select value={remoteType} onChange={(e) => setRemoteType(e.target.value as Job['remoteType'])} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm bg-white">
                    <option value="remote">Remote</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="onsite">Onsite</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Type</label>
                  <select value={employmentType} onChange={(e) => setEmploymentType(e.target.value as Job['employmentType'])} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm bg-white">
                    <option value="full-time">Full-time</option>
                    <option value="contract">Contract</option>
                    <option value="part-time">Part-time</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Min Salary</label>
                  <input required type="number" min="0" value={salaryMin} onChange={(e) => setSalaryMin(e.target.value)} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Max Salary</label>
                  <input required type="number" min="0" value={salaryMax} onChange={(e) => setSalaryMax(e.target.value)} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Currency</label>
                <select value={itemCurrency} onChange={(e) => setItemCurrency(e.target.value as CurrencyCode)} className="w-full max-w-[160px] border border-slate-300 rounded-md px-3 py-2 text-sm bg-white">
                  {CURRENCY_LIST.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Role Summary</label>
                <textarea required minLength={10} maxLength={2400} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Requirements (Optional)</label>
                <textarea maxLength={1600} rows={2} value={requirements} onChange={(e) => setRequirements(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
                  {submitting ? 'Posting...' : 'Publish Job'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Apply Modal */}
      {applyTarget && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-xs font-medium text-blue-700">Apply for Role</p>
                <h2 className="font-display text-lg font-bold text-[#0B1F3A]">{applyTarget.title}</h2>
              </div>
              <button type="button" onClick={() => setApplyTarget(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleApply} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Cover Note</label>
                <textarea required minLength={10} maxLength={2000} rows={4} value={coverNote} onChange={(e) => setCoverNote(e.target.value)} placeholder="Summarize relevant international experience and availability..." className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Portfolio or LinkedIn URL (Optional)</label>
                <input type="url" maxLength={240} value={portfolioUrl} onChange={(e) => setPortfolioUrl(e.target.value)} placeholder="https://" className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <button type="submit" disabled={submitting} className="w-full py-2.5 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
                {submitting ? 'Submitting...' : 'Submit Application'}
              </button>
            </form>
          </div>
        </div>
      )}

      <ReviewAndReportModal action={modalAction} onClose={() => setModalAction(null)} />
    </div>
  );
}
