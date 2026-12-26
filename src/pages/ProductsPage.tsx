import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Flag, MessageSquare, Plus, Search, Star, X } from 'lucide-react';
import { ReviewAndReportModal, type ModalAction } from '../components/ReviewAndReportModal';
import { SafeImage } from '../components/SafeImage';
import { useApp } from '../context/AppContext';
import { IMAGE_KEY_OPTIONS, resolveImageSrc } from '../lib/assets';
import { CURRENCY_LIST, formatMoney } from '../lib/currencies';
import {
  createOrder,
  createProduct,
  fetchProducts,
  fetchReviewsForTarget,
  validateListingOnServer,
} from '../lib/dataService';
import type { CurrencyCode, Product, Review } from '../lib/types';

export function ProductsPage() {
  const { user, profile, currency, searchQuery, setSearchQuery, notify, navigate } = useApp();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [showCreate, setShowCreate] = useState(false);
  const [modalAction, setModalAction] = useState<ModalAction | null>(null);
  const [orderTarget, setOrderTarget] = useState<Product | null>(null);
  const [orderQty, setOrderQty] = useState(1);
  const [shippingNote, setShippingNote] = useState('');
  const [reviewsModal, setReviewsModal] = useState<{ item: Product; reviews: Review[] } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Industrial Hardware');
  const [price, setPrice] = useState('');
  const [itemCurrency, setItemCurrency] = useState<CurrencyCode>(currency);
  const [moq, setMoq] = useState('1');
  const [unit, setUnit] = useState('unit');
  const [stock, setStock] = useState('100');
  const [originCountry, setOriginCountry] = useState(profile?.country || '');
  const [imageKey, setImageKey] = useState('cnc');
  const [description, setDescription] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const items = await fetchProducts(50);
      setProducts(items);
    } catch {
      notify('Unable to load product listings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const categories = useMemo(() => {
    const unique = new Set(products.map((p) => p.category));
    return ['All', ...Array.from(unique)];
  }, [products]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat = categoryFilter === 'All' || p.category === categoryFilter;
      const matchesQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.sellerName.toLowerCase().includes(q) ||
        p.originCountry.toLowerCase().includes(q);
      return matchesCat && matchesQ;
    });
  }, [products, categoryFilter, searchQuery]);

  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      notify('Please sign in to publish a product.', 'info');
      navigate('/auth');
      return;
    }
    setSubmitting(true);
    try {
      const serverCheck = await validateListingOnServer({
        title,
        description,
        price: Number(price),
        currency: itemCurrency,
      });
      if (!serverCheck.valid) {
        notify(serverCheck.errors?.[0] || 'Listing did not pass validation.', 'error');
        setSubmitting(false);
        return;
      }
      await createProduct(user.uid, {
        sellerName: profile?.displayName || user.displayName || 'Seller',
        companyId: profile?.companyId || '',
        title,
        category,
        description,
        price: Number(price),
        currency: itemCurrency,
        moq: Number(moq),
        unit,
        stock: Number(stock),
        originCountry: originCountry || 'Global',
        imageKey,
      });
      notify('Product listing published.', 'success');
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setPrice('');
      await loadData();
    } catch {
      notify('Failed to publish product. Check all required fields.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!orderTarget) return;
    if (!user) {
      notify('Please sign in to place an order.', 'info');
      navigate('/auth');
      return;
    }
    if (orderTarget.sellerId === user.uid) {
      notify('You cannot order your own product.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await createOrder(user.uid, profile?.displayName || user.displayName || 'Buyer', {
        sellerId: orderTarget.sellerId,
        itemType: 'product',
        itemId: orderTarget.productId,
        itemTitle: orderTarget.title,
        quantity: Math.max(orderTarget.moq, orderQty),
        unitPrice: orderTarget.price,
        currency: orderTarget.currency,
        shippingNote,
        paymentProvider: 'invoice_request',
      });
      notify('Order request submitted. Track status inside your Workspace.', 'success');
      setOrderTarget(null);
      setShippingNote('');
    } catch {
      notify('Could not submit order request.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openReviews = async (item: Product) => {
    try {
      const reviews = await fetchReviewsForTarget('product', item.productId);
      setReviewsModal({ item, reviews });
    } catch {
      setReviewsModal({ item, reviews: [] });
    }
  };

  return (
    <div className="bg-white">
      <div className="border-b border-slate-200 bg-[#F6F8FB]">
        <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-1.5">Product Marketplace</p>
              <h1 className="font-display text-3xl font-bold text-[#0B1F3A]">Global B2B Products &amp; Wholesale</h1>
              <p className="text-sm text-slate-600 mt-1.5">
                Display prices converted to {currency} for browsing. Final invoices reflect listing currency.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (user ? setShowCreate(true) : navigate('/auth'))}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              List Product
            </button>
          </div>

          <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search products, sellers, origin countries..."
                className="w-full bg-white border border-slate-300 rounded-md pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    categoryFilter === cat
                      ? 'bg-blue-700 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-[1280px] mx-auto px-5 lg:px-10 py-12">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[1, 2, 3].map((n) => (
              <div key={n} className="border border-slate-200 rounded-lg overflow-hidden animate-pulse">
                <div className="aspect-[4/3] bg-slate-200" />
                <div className="p-5 space-y-3">
                  <div className="h-3 bg-slate-200 rounded w-1/2" />
                  <div className="h-5 bg-slate-200 rounded w-3/4" />
                  <div className="h-4 bg-slate-200 rounded w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="border border-slate-200 rounded-lg p-12 text-center bg-[#F6F8FB]">
            <h2 className="font-display text-xl font-semibold text-[#0B1F3A] mb-2">No product listings found</h2>
            <p className="text-sm text-slate-600 mb-6 max-w-md mx-auto">
              Publish the first product listing or sign in as platform admin to initialize the starter catalog.
            </p>
            <button
              type="button"
              onClick={() => (user ? setShowCreate(true) : navigate('/auth'))}
              className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 cursor-pointer"
            >
              Publish First Product
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {filtered.map((item) => (
              <article
                key={item.productId}
                className="border border-slate-200 rounded-lg overflow-hidden bg-white flex flex-col hover:shadow-md transition-shadow"
              >
                <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                  <SafeImage
                    src={resolveImageSrc(item.imageKey)}
                    alt={item.title}
                    className="w-full h-full object-cover"
                    fallbackLabel={item.category}
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col">
                  <p className="text-xs text-slate-500 mb-1.5">
                    {item.category} <span aria-hidden="true">·</span> {item.originCountry}
                    {item.featured ? (
                      <>
                        {' '}
                        <span aria-hidden="true">·</span> <span className="text-blue-700 font-medium">Featured</span>
                      </>
                    ) : null}
                  </p>
                  <h2 className="font-display text-base font-semibold text-[#0B1F3A] mb-1.5">{item.title}</h2>
                  <p className="text-xs text-slate-500 mb-3">Sold by {item.sellerName}</p>
                  <p className="text-sm text-slate-600 leading-relaxed line-clamp-2 mb-4 flex-1">{item.description}</p>

                  <div className="pt-3 border-t border-slate-100 mb-4 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-base font-bold text-[#0B1F3A] tabular-nums">
                      {formatMoney(item.price, item.currency, currency)}
                      <span className="text-xs font-normal text-slate-500"> / {item.unit}</span>
                    </span>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      MOQ {item.moq} · Stock {item.stock}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOrderTarget(item);
                        setOrderQty(item.moq);
                      }}
                      className="flex-1 py-2 px-3 text-xs font-semibold bg-blue-700 text-white rounded hover:bg-blue-800 cursor-pointer"
                    >
                      Request Order
                    </button>
                    <button
                      type="button"
                      aria-label="Message seller"
                      onClick={() =>
                        setModalAction({
                          mode: 'message',
                          targetType: 'product',
                          targetId: item.productId,
                          targetTitle: item.title,
                          recipientId: item.sellerId,
                          recipientName: item.sellerName,
                          threadType: 'product',
                        })
                      }
                      className="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="View and add reviews"
                      onClick={() => void openReviews(item)}
                      className="p-2 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Star className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Report listing"
                      onClick={() =>
                        setModalAction({
                          mode: 'report',
                          targetType: 'product',
                          targetId: item.productId,
                          targetTitle: item.title,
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

      {/* Create Product Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl p-6 my-8">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-xl font-bold text-[#0B1F3A]">Publish Product Listing</h2>
              <button type="button" onClick={() => setShowCreate(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateProduct} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Product Title</label>
                <input required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
                  <input required maxLength={60} value={category} onChange={(e) => setCategory(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Origin Country</label>
                  <input required maxLength={80} value={originCountry} onChange={(e) => setOriginCountry(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Price</label>
                  <input required type="number" min="0.01" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Currency</label>
                  <select value={itemCurrency} onChange={(e) => setItemCurrency(e.target.value as CurrencyCode)} className="w-full border border-slate-300 rounded-md px-2 py-2 text-sm bg-white">
                    {CURRENCY_LIST.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">MOQ</label>
                  <input required type="number" min="1" value={moq} onChange={(e) => setMoq(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Unit</label>
                  <input required maxLength={30} value={unit} onChange={(e) => setUnit(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Available Stock</label>
                  <input required type="number" min="0" value={stock} onChange={(e) => setStock(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Catalog Visual</label>
                  <select value={imageKey} onChange={(e) => setImageKey(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm bg-white">
                    {IMAGE_KEY_OPTIONS.map((opt) => <option key={opt.key} value={opt.key}>{opt.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Specifications &amp; Description</label>
                <textarea required minLength={10} maxLength={2400} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer">Cancel</button>
                <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-60 cursor-pointer">
                  {submitting ? 'Publishing...' : 'Publish Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Order Modal */}
      {orderTarget && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-6">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-xs font-medium text-blue-700">Order Request</p>
                <h2 className="font-display text-lg font-bold text-[#0B1F3A]">{orderTarget.title}</h2>
              </div>
              <button type="button" onClick={() => setOrderTarget(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handlePlaceOrder} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Quantity (min {orderTarget.moq})</label>
                <input
                  type="number"
                  min={orderTarget.moq}
                  max={Math.max(orderTarget.moq, orderTarget.stock)}
                  required
                  value={orderQty}
                  onChange={(e) => setOrderQty(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="p-3 bg-[#F6F8FB] border border-slate-200 rounded-md flex items-center justify-between text-sm">
                <span className="text-slate-600">Estimated Total</span>
                <span className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                  {formatMoney(orderTarget.price * Math.max(orderTarget.moq, orderQty), orderTarget.currency, currency)}
                </span>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Shipping / Trade Terms Note</label>
                <textarea rows={3} maxLength={400} value={shippingNote} onChange={(e) => setShippingNote(e.target.value)} placeholder="Destination port, Incoterms, or invoice request..." className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm" />
              </div>
              <p className="text-xs text-slate-500">
                Created as a local pending-payment order request. External payment gateways remain configurable for later setup.
              </p>
              <button type="submit" disabled={submitting} className="w-full py-2.5 text-sm font-semibold bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:opacity-60 cursor-pointer">
                {submitting ? 'Submitting...' : 'Submit Order Request'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Reviews Modal */}
      {reviewsModal && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg p-6 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-xs font-medium text-blue-700">Reviews &amp; Ratings</p>
                <h2 className="font-display text-lg font-bold text-[#0B1F3A]">{reviewsModal.item.title}</h2>
              </div>
              <button type="button" onClick={() => setReviewsModal(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-4 mb-6">
              {reviewsModal.reviews.length === 0 ? (
                <p className="text-sm text-slate-600">No reviews posted yet for this product.</p>
              ) : (
                reviewsModal.reviews.map((rev) => (
                  <div key={rev.reviewId} className="border-b border-slate-100 pb-3">
                    <p className="text-xs text-slate-500 mb-1">
                      <span className="font-semibold text-[#0B1F3A]">{rev.authorName}</span> · {rev.rating}/5
                    </p>
                    <p className="text-sm text-slate-700">{rev.comment}</p>
                  </div>
                ))
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                const target = reviewsModal.item;
                setReviewsModal(null);
                setModalAction({
                  mode: 'review',
                  targetType: 'product',
                  reviewTargetType: 'product',
                  targetId: target.productId,
                  targetTitle: target.title,
                });
              }}
              className="w-full py-2 text-sm font-semibold bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] cursor-pointer"
            >
              Write a Review
            </button>
          </div>
        </div>
      )}

      <ReviewAndReportModal action={modalAction} onClose={() => setModalAction(null)} />
    </div>
  );
}
