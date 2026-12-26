import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { SafeImage } from '../components/SafeImage';
import { useApp } from '../context/AppContext';
import { ASSETS, resolveImageSrc } from '../lib/assets';
import { formatMoney } from '../lib/currencies';
import { fetchProducts } from '../lib/dataService';
import type { AppRoute, Product } from '../lib/types';

const SECTORS = [
  {
    title: 'Industrial Hardware & CNC',
    category: 'Manufacturing',
    description: 'Precision machined components, aerospace assemblies, and verified ISO tooling suppliers.',
    image: ASSETS.productCncTurbine,
    route: '/products' as AppRoute,
  },
  {
    title: 'Solar & Renewable Energy',
    category: 'Energy Export',
    description: 'Commercial photovoltaic modules, inverters, and bulk power infrastructure equipment.',
    image: ASSETS.productSolarModule,
    route: '/products' as AppRoute,
  },
  {
    title: 'Medical & Lab Systems',
    category: 'Diagnostic Hardware',
    description: 'Benchtop analytical instruments, optical sensors, and clinical procurement catalogs.',
    image: ASSETS.productLabSensor,
    route: '/products' as AppRoute,
  },
];

const MODULE_LINKS: Array<{ index: string; label: string; summary: string; route: AppRoute }> = [
  { index: '01', label: 'Products', summary: 'Buy and sell B2B goods', route: '/products' },
  { index: '02', label: 'Services', summary: 'Hire global specialists', route: '/services' },
  { index: '03', label: 'Jobs', summary: 'International recruitment', route: '/jobs' },
  { index: '04', label: 'Projects', summary: 'Freelance work & bidding', route: '/projects' },
  { index: '05', label: 'Partnerships', summary: 'JV, OEM & distribution', route: '/partnerships' },
  { index: '06', label: 'Companies', summary: 'Registered supplier profiles', route: '/companies' },
];

export function HomePage() {
  const { navigate, currency, user } = useApp();
  const [term, setTerm] = useState('');
  const [scope, setScope] = useState<AppRoute>('/products');
  const [liveProducts, setLiveProducts] = useState<Product[]>([]);

  useEffect(() => {
    let active = true;
    fetchProducts(3)
      .then((items) => {
        if (active) setLiveProducts(items);
      })
      .catch(() => {
        // Leave sector portals visible if unauthenticated read fails or catalog is empty.
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    navigate(scope, { q: term.trim() });
  };

  return (
    <div className="bg-white">
      {/* Hero Section */}
      <section className="relative bg-[#0B1F3A] text-white overflow-hidden">
        <SafeImage
          src={ASSETS.heroGlobalTrade}
          alt="International business skyline overlooking a global shipping harbor"
          className="absolute inset-0 w-full h-full object-cover object-center"
          fallbackLabel="WORLDNEXA Global Commerce"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#071528]/95 via-[#0B1F3A]/82 to-[#0B1F3A]/45"
        />
        <div className="relative max-w-[1280px] mx-auto px-5 lg:px-10 py-20 lg:py-28">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-blue-200 tracking-wide mb-4">
              Global Business Marketplace
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold leading-[1.08] tracking-tight text-white mb-5">
              One World. One Marketplace. Endless Opportunities.
            </h1>
            <p className="text-base sm:text-lg text-slate-200 leading-relaxed mb-8 max-w-xl">
              Connect manufacturers, exporters, buyers, agencies, clients, and independent professionals on a single multi-currency trade platform.
            </p>

            {/* Unified Global Search Bar */}
            <form
              onSubmit={handleSearch}
              className="bg-white rounded-md p-2 flex flex-col sm:flex-row gap-2 max-w-2xl shadow-lg"
            >
              <div className="flex items-center flex-1 px-2.5 gap-2">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  placeholder="Search products, services, roles, or partners..."
                  aria-label="Search WORLDNEXA marketplace"
                  className="w-full py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none bg-transparent"
                />
              </div>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as AppRoute)}
                aria-label="Search category"
                className="border border-slate-200 rounded px-3 py-2 text-sm text-slate-700 bg-slate-50 cursor-pointer"
              >
                <option value="/products">Products</option>
                <option value="/services">Services</option>
                <option value="/jobs">Jobs</option>
                <option value="/projects">Projects</option>
                <option value="/partnerships">Partnerships</option>
                <option value="/companies">Companies</option>
              </select>
              <button
                type="submit"
                className="px-5 py-2.5 text-sm font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Search
              </button>
            </form>

            <div className="mt-7 flex flex-wrap items-center gap-6">
              <button
                type="button"
                onClick={() => navigate('/products')}
                className="inline-flex items-center gap-2 text-sm font-semibold text-white hover:text-blue-200 transition-colors cursor-pointer"
              >
                Explore Marketplace
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate(user ? '/dashboard' : '/auth')}
                className="text-sm font-medium text-slate-200 hover:text-white underline underline-offset-4 cursor-pointer"
              >
                {user ? 'Go to Workspace' : 'Register Company or Account'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Core Marketplace Navigation Strip */}
      <section className="border-b border-slate-200 bg-[#F6F8FB]">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-8">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-6">
            {MODULE_LINKS.map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => navigate(item.route)}
                className="text-left group cursor-pointer"
              >
                <p className="font-mono text-xs text-blue-700 tabular-nums mb-1">{item.index}.</p>
                <p className="font-display text-sm font-semibold text-[#0B1F3A] group-hover:text-blue-700 transition-colors">
                  {item.label}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">{item.summary}</p>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Featured Catalog / Key Trade Sectors */}
      <section className="max-w-[1280px] mx-auto px-5 lg:px-10 py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-semibold text-blue-700 tracking-wide mb-2">
              {liveProducts.length > 0 ? 'Live Listings' : 'Priority Trade Sectors'}
            </p>
            <h2 className="font-display text-3xl font-bold text-[#0B1F3A]">
              {liveProducts.length > 0 ? 'Featured Marketplace Products' : 'Built for Global Trade & Sourcing'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigate('/products')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0B1F3A] hover:text-blue-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            View all products
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {liveProducts.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {liveProducts.map((product) => (
              <article
                key={product.productId}
                onClick={() => navigate('/products')}
                className="group cursor-pointer border border-slate-200 rounded-lg overflow-hidden bg-white hover:shadow-md transition-all duration-200"
              >
                <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                  <SafeImage
                    src={resolveImageSrc(product.imageKey)}
                    alt={product.title}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    fallbackLabel={product.category}
                  />
                </div>
                <div className="p-5">
                  <p className="text-xs text-slate-500 mb-1.5">
                    {product.category} <span aria-hidden="true">·</span> {product.originCountry}
                  </p>
                  <h3 className="font-display text-base font-semibold text-[#0B1F3A] mb-2 line-clamp-2">
                    {product.title}
                  </h3>
                  <div className="flex items-baseline justify-between gap-2 pt-3 border-t border-slate-100">
                    <span className="font-mono text-sm font-semibold text-[#0B1F3A] tabular-nums">
                      {formatMoney(product.price, product.currency, currency)} / {product.unit}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">MOQ {product.moq}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {SECTORS.map((sector) => (
              <article
                key={sector.title}
                onClick={() => navigate(sector.route)}
                className="group cursor-pointer border border-slate-200 rounded-lg overflow-hidden bg-white hover:shadow-md transition-all duration-200"
              >
                <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                  <SafeImage
                    src={sector.image}
                    alt={sector.title}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    fallbackLabel={sector.category}
                  />
                </div>
                <div className="p-5">
                  <p className="text-xs text-slate-500 mb-1.5">{sector.category}</p>
                  <h3 className="font-display text-base font-semibold text-[#0B1F3A] mb-2">
                    {sector.title}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{sector.description}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Split Editorial Showcase: Services, Talent & Bidding */}
      <section className="border-t border-slate-200 bg-[#F6F8FB]">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-20">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-stretch">
            <div className="rounded-lg overflow-hidden border border-slate-200 min-h-[300px]">
              <SafeImage
                src={ASSETS.serviceGlobalAdvisory}
                alt="International executive advisory team reviewing global strategy charts"
                className="w-full h-full object-cover"
                fallbackLabel="Global Services & Talent"
              />
            </div>
            <div className="flex flex-col justify-center">
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-2">
                Services, Jobs &amp; Freelance Work
              </p>
              <h2 className="font-display text-3xl font-bold text-[#0B1F3A] mb-4">
                Source specialized expertise and international talent in one workspace.
              </h2>
              <p className="text-base text-slate-600 leading-relaxed mb-6">
                Engage B2B consulting and engineering agencies, recruit full-time cross-border leaders, or publish scoped projects where independent specialists submit structured bids and delivery timelines.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/services')}
                  className="px-5 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] transition-colors cursor-pointer"
                >
                  Browse Services
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/jobs')}
                  className="px-5 py-2.5 text-sm font-semibold border border-slate-300 bg-white text-[#0B1F3A] rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Explore Jobs
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/projects')}
                  className="px-5 py-2.5 text-sm font-semibold border border-slate-300 bg-white text-[#0B1F3A] rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Freelance Bidding
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Split Editorial Showcase: Partnerships & Payments */}
      <section className="border-t border-slate-200 bg-white">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-20">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-stretch">
            <div className="flex flex-col justify-center order-2 lg:order-1">
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-2">
                Cross-Border Growth &amp; Commerce
              </p>
              <h2 className="font-display text-3xl font-bold text-[#0B1F3A] mb-4">
                Structured for partnerships, multi-currency trade, and secure billing.
              </h2>
              <p className="text-base text-slate-600 leading-relaxed mb-6">
                Discover joint ventures, regional distributors, and OEM/ODM alliances. Prices adapt across seven global currencies, and server-side Razorpay endpoints are staged for UPI, Google Pay, PhonePe, Paytm, and card payments once configured.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/partnerships')}
                  className="px-5 py-2.5 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 transition-colors cursor-pointer"
                >
                  View Partnerships
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/pricing')}
                  className="px-5 py-2.5 text-sm font-semibold border border-slate-300 text-[#0B1F3A] rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Plans &amp; Payment Setup
                </button>
              </div>
            </div>
            <div className="rounded-lg overflow-hidden border border-slate-200 min-h-[300px] order-1 lg:order-2">
              <SafeImage
                src={ASSETS.partnershipCargoHub}
                alt="International maritime freight logistics hub with blue cargo containers"
                className="w-full h-full object-cover"
                fallbackLabel="Global Partnerships & Logistics"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
