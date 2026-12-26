import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { ExternalLink, Flag, MessageSquare, Plus, Search, Star, Upload, X } from 'lucide-react';
import { ReviewAndReportModal, type ModalAction } from '../components/ReviewAndReportModal';
import { useApp } from '../context/AppContext';
import {
  createCompany,
  fetchCompanies,
  inspectUploadOnServer,
  validateListingOnServer,
} from '../lib/dataService';
import type { BusinessType, Company } from '../lib/types';

export function CompaniesPage() {
  const { user, searchQuery, setSearchQuery, notify, navigate } = useApp();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<'all' | BusinessType>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [modalAction, setModalAction] = useState<ModalAction | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [website, setWebsite] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('manufacturer');
  const [yearFounded, setYearFounded] = useState('2018');
  const [employeeRange, setEmployeeRange] = useState('50-200');
  const [certText, setCertText] = useState('');
  const [description, setDescription] = useState('');
  const [docCheckMessage, setDocCheckMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      setCompanies(await fetchCompanies(50));
    } catch {
      notify('Unable to load company directory.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return companies.filter((c) => {
      const okType = typeFilter === 'all' || c.businessType === typeFilter;
      const okQ =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.industry.toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q);
      return okType && okQ;
    });
  }, [companies, typeFilter, searchQuery]);

  const handleFileCheck = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const result = await inspectUploadOnServer(file);
    if (result.allowed) {
      setDocCheckMessage(`Validated: ${result.sanitizedFilename} (${result.mimeType}, ${(file.size / 1024).toFixed(1)} KB). Ready for storage once bucket rules are enabled.`);
    } else {
      setDocCheckMessage(`Rejected: ${result.reason || 'File failed security inspection.'}`);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/auth');
      return;
    }
    setSubmitting(true);
    try {
      const check = await validateListingOnServer({ title: name, description, website: website.trim() || undefined });
      if (!check.valid) {
        notify(check.errors?.[0] || 'Company details failed validation.', 'error');
        setSubmitting(false);
        return;
      }
      await createCompany(user.uid, {
        name,
        industry,
        country,
        city,
        website,
        description,
        businessType,
        yearFounded: Number(yearFounded),
        employeeRange,
        certifications: certText.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10),
      });
      notify('Company profile registered. Admin verification can be requested.', 'success');
      setShowCreate(false);
      setName('');
      setDescription('');
      setDocCheckMessage(null);
      await loadData();
    } catch {
      notify('Could not register company profile.', 'error');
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
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-1.5">Business Directory</p>
              <h1 className="font-display text-3xl font-bold text-[#0B1F3A]">Registered Companies &amp; Suppliers</h1>
              <p className="text-sm text-slate-600 mt-1.5">
                Discover international manufacturers, exporters, suppliers, and specialist agencies.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (user ? setShowCreate(true) : navigate('/auth'))}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Register Company
            </button>
          </div>
          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search company, industry, or country..." className="w-full bg-white border border-slate-300 rounded-md pl-9 pr-3 py-2 text-sm" />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | BusinessType)}
              className="bg-white border border-slate-300 rounded-md px-3 py-2 text-sm cursor-pointer"
            >
              <option value="all">All Business Types</option>
              <option value="manufacturer">Manufacturer</option>
              <option value="supplier">Supplier</option>
              <option value="exporter">Exporter</option>
              <option value="agency">Agency</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
        </div>
      </div>

      <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-12">
        {loading ? (
          <p className="text-sm text-slate-500">Loading companies...</p>
        ) : filtered.length === 0 ? (
          <div className="border border-slate-200 rounded-lg p-12 text-center bg-[#F6F8FB]">
            <h2 className="font-display text-xl font-semibold text-[#0B1F3A] mb-2">No companies registered yet</h2>
            <p className="text-sm text-slate-600 mb-6">Register your company profile to showcase certifications and global capacity.</p>
            <button type="button" onClick={() => (user ? setShowCreate(true) : navigate('/auth'))} className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
              Register First Company
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {filtered.map((co) => (
              <article key={co.companyId} className="border border-slate-200 rounded-lg p-6 bg-white flex flex-col">
                <p className="text-xs text-slate-500 mb-1.5">
                  <span className="capitalize">{co.businessType}</span> <span aria-hidden="true">·</span> {co.industry} <span aria-hidden="true">·</span> {co.city ? `${co.city}, ` : ''}{co.country}
                  {co.verified ? (
                    <>
                      {' '}
                      <span aria-hidden="true">·</span> <span className="text-emerald-700 font-semibold">Verified</span>
                    </>
                  ) : null}
                </p>
                <h2 className="font-display text-xl font-bold text-[#0B1F3A] mb-2">{co.name}</h2>
                <p className="text-sm text-slate-600 leading-relaxed mb-4 flex-1">{co.description}</p>
                <p className="text-xs text-slate-500 mb-4 font-mono tabular-nums">
                  {co.yearFounded ? `Est. ${co.yearFounded}` : ''}{co.employeeRange ? ` · ${co.employeeRange} employees` : ''}
                  {co.certifications && co.certifications.length > 0 ? ` · ${co.certifications.join(', ')}` : ''}
                </p>
                <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setModalAction({
                          mode: 'message',
                          targetType: 'company',
                          targetId: co.companyId,
                          targetTitle: co.name,
                          recipientId: co.ownerId,
                          recipientName: co.name,
                          threadType: 'company',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0B1F3A] text-white rounded hover:bg-[#132C4E] cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Contact
                    </button>
                    <button
                      type="button"
                      aria-label="Review company"
                      onClick={() =>
                        setModalAction({
                          mode: 'review',
                          targetType: 'company',
                          reviewTargetType: 'company',
                          targetId: co.companyId,
                          targetTitle: co.name,
                        })
                      }
                      className="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Star className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Report company"
                      onClick={() => setModalAction({ mode: 'report', targetType: 'company', targetId: co.companyId, targetTitle: co.name })}
                      className="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>
                  {co.website && /^https:\/\//i.test(co.website) ? (
                    <a
                      href={co.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                    >
                      Website
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : null}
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
              <h2 className="font-display text-xl font-bold text-[#0B1F3A]">Register Company Profile</h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Company Legal Name</label>
                  <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Business Type</label>
                  <select value={businessType} onChange={(e) => setBusinessType(e.target.value as BusinessType)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white">
                    <option value="manufacturer">Manufacturer</option>
                    <option value="supplier">Supplier</option>
                    <option value="exporter">Exporter</option>
                    <option value="agency">Agency</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Industry</label>
                  <input required maxLength={80} value={industry} onChange={(e) => setIndustry(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Country</label>
                  <input required maxLength={80} value={country} onChange={(e) => setCountry(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">City</label>
                  <input maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Founded Year</label>
                  <input type="number" min="1800" max="2030" value={yearFounded} onChange={(e) => setYearFounded(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Employees</label>
                  <input maxLength={40} value={employeeRange} onChange={(e) => setEmployeeRange(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Website (https)</label>
                  <input type="url" maxLength={240} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Certifications (Comma-separated)</label>
                <input value={certText} onChange={(e) => setCertText(e.target.value)} placeholder="ISO 9001, CE, AS9100D" className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Company Capabilities</label>
                <textarea required minLength={10} maxLength={2000} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="p-3 bg-[#F6F8FB] border border-slate-200 rounded-md">
                <label className="flex items-center gap-2 text-xs font-medium text-[#0B1F3A] cursor-pointer">
                  <Upload className="w-4 h-4 text-blue-700" />
                  <span>Check registration certificate (PDF / PNG / JPEG / WebP, max 5 MB)</span>
                  <input type="file" onChange={handleFileCheck} accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" />
                </label>
                {docCheckMessage && <p className="text-xs text-slate-600 mt-2">{docCheckMessage}</p>}
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm text-slate-600">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md cursor-pointer">
                  {submitting ? 'Registering...' : 'Register Company'}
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
