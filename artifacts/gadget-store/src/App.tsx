import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, Show, SignIn, SignUp, useClerk } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import {
  Activity, ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Box, Check, ChevronDown,
  CircleAlert, CreditCard, Headphones, Heart, LoaderCircle, LockKeyhole, Menu, MessageCircle,
  Minus, Plus, Search, Settings, ShieldCheck, ShoppingBag, Truck, X, Star, LogOut
} from 'lucide-react';
import {
  useAddCartItem, useAddSupportMessage, useCreateAdminProduct, useCreateOrder,
  useCreateSupportTicket, useGetAdminOverview, useGetAdminSettings, useGetCart, useGetOrder, useGetProduct,
  useGetAdminSupportTicket, useGetStore, useGetSupportTicket, useListAdminOrders,
  useListAdminSupportTickets, useListCategories, useListFaqs,
  useListProducts, useRemoveCartItem, useUpdateAdminOrder, useUpdateAdminProduct,
  useUpdateCartItem, useReplyAdminSupportTicket, useSendAdminEmailTest,
  useUpdateAdminSettings, setStoreSlug, useGetAdminAccessStatus, useCancelAdminAccess,
  useRequestAdminAccessCode, useVerifyAdminAccessCode, useGetWishlist, useAddWishlistItem,
  useRemoveWishlistItem, useListProductReviews, useCreateProductReview, useListAdminProducts,
  useListAdminCategories, useListAdminCustomers, useListAdminReviews, useUpdateAdminReview,
  useCreateAdminCategory, useUpdateAdminCategory, useDeleteAdminCategory, useDeleteAdminProduct,
  useUpdateAdminSupportTicket,
  useRequestAdminUploadUrl, usePublishAdminUpload,
  useVerifyPaystackPayment,
  getGetAdminOverviewQueryKey, getGetCartQueryKey, getGetOrderQueryKey,
  getGetProductQueryKey, getGetSupportTicketQueryKey, getListAdminOrdersQueryKey,
  getListAdminSupportTicketsQueryKey, getGetAdminSupportTicketQueryKey,
  getGetAdminSettingsQueryKey, getListProductsQueryKey, getGetAdminAccessStatusQueryKey,
  getGetWishlistQueryKey, getListAdminProductsQueryKey, getListAdminCategoriesQueryKey,
  getListAdminCustomersQueryKey, getListAdminReviewsQueryKey, getListProductReviewsQueryKey,
  getGetStoreQueryKey,
} from '@workspace/api-client-react';
import type { AdminOrder, AdminProductInput, AdminProductUpdate, Product, Specification, AdminStoreSettingsUpdateCurrency } from '@workspace/api-client-react';
import { Link, Route, Router as WouterRouter, Switch, useLocation, useRoute } from 'wouter';

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
setStoreSlug(import.meta.env.VITE_STORE_SLUG?.trim() || 'gadget-store');
// Without a Clerk key the shop still runs; only staff sign-in is switched off.
const authEnabled = Boolean(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkPubKey = authEnabled && publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: '#bd8f2f', colorForeground: '#252a34', colorMutedForeground: '#777d86',
    colorDanger: '#b84d43', colorBackground: '#fffdf8', colorInput: '#fffdf8',
    colorInputForeground: '#252a34', colorNeutral: '#252a34', fontFamily: 'DM Sans',
    borderRadius: '0.75rem',
  },
  elements: {
    rootBox: 'w-full max-w-[440px] flex justify-center',
    cardBox: 'bg-[#fffdf8] rounded-2xl w-[440px] max-w-full overflow-hidden shadow-xl',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-[#252a34] font-semibold',
    headerSubtitle: 'text-[#777d86]',
    socialButtonsBlockButtonText: 'text-[#252a34]',
    formFieldLabel: 'text-[#343945]',
    footerActionLink: 'text-[#87631f]',
    footerActionText: 'text-[#777d86]',
    dividerText: 'text-[#777d86]',
    identityPreviewEditButton: 'text-[#87631f]',
    formFieldSuccessText: 'text-emerald-700',
    alertText: 'text-[#343945]',
    logoBox: 'mb-2',
    logoImage: 'max-h-10',
    socialButtonsBlockButton: 'border-[#e4ddcf] bg-[#fffdf8]',
    formButtonPrimary: 'bg-[#252a34] hover:bg-[#414752]',
    formFieldInput: 'border-[#e4ddcf] bg-[#fffdf8] text-[#252a34]',
    footerAction: 'border-t border-[#eee8dd]',
    dividerLine: 'bg-[#e4ddcf]',
    alert: 'border-[#e4ddcf]',
    otpCodeFieldInput: 'border-[#e4ddcf] bg-[#fffdf8] text-[#252a34]',
    formFieldRow: 'mb-4',
    main: 'text-[#252a34]',
  },
};
function stripBase(path: string) {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
}

function getCartToken() {
  const key = 'gadget-store-cart-identity';
  let token = window.localStorage.getItem(key);
  if (!token) {
    token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
    window.localStorage.setItem(key, token);
  }
  return token;
}
const cartToken = getCartToken();
function getWishlistToken() {
  const key = 'gadget-store-wishlist-identity';
  let token = window.localStorage.getItem(key);
  if (!token) { token = `${crypto.randomUUID()}${crypto.randomUUID()}`; window.localStorage.setItem(key, token); }
  return token;
}
const wishlistToken = getWishlistToken();
const formatMoney = (minor: number, currency?: string) => {
  const code = currency || queryClient.getQueryData<{ currency: string }>(getGetStoreQueryKey())?.currency || window.localStorage.getItem('gadget-store-currency') || 'USD';
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: code, minimumFractionDigits: code === 'NGN' ? 0 : 2, maximumFractionDigits: code === 'NGN' ? 0 : 2 }).format(minor / 100);
};
function categoryCover(slug: string, name: string) {
  const key = `${slug} ${name}`.toLowerCase();
  const image = /headphone|audio|earbud|watch|wearable|accessor/.test(key)
    ? 'gadget-audio-wearables.jpg'
    : /laptop|macbook|tablet|computer/.test(key)
      ? 'gadget-computing.jpg'
      : 'gadget-phones.jpg';
  return `${basePath}/images/${image}`;
}
const human = (value?: string) => (value || '').replaceAll('_', ' ').replace(/\b\w/g, (x) => x.toUpperCase());
const errorText = (error: unknown) => {
  const e = error as { message?: string; status?: number; response?: { status?: number } };
  return e?.response?.status === 403 || e?.status === 403
    ? 'Your account is signed in, but it does not have permission to access this store area.'
    : e?.message || 'Something went wrong. Please try again.';
};
const isForbidden = (error: unknown) => {
  const e = error as { status?: number; response?: { status?: number } };
  return e?.response?.status === 403 || e?.status === 403;
};

function Image({ src, alt, className = '' }: { src?: string; alt: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken
    ? <img src={src} alt={alt} className={className} onError={() => setBroken(true)} />
    : null;
}
function Notice({ children, kind = 'info' }: { children: ReactNode; kind?: 'info' | 'error' | 'success' }) {
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`notice notice-${kind}`} data-testid={`notice-${kind}`}>{children}</div>;
}
function Loading({ label = 'Loading store data' }: { label?: string }) {
  return <div className="loading-stack" role="status" data-testid="status-loading"><span className="skeleton skeleton-line" /><span className="skeleton skeleton-line short" /><span className="skeleton skeleton-block" /><span>{label}</span></div>;
}
function QueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="state-panel"><CircleAlert size={26} /><h2>We couldn’t load this view</h2><p>{errorText(error)}</p><button className="button button-dark" onClick={retry} data-testid="button-retry">Try again</button></div>;
}

function StoreHeader() {
  const [, setLocation] = useLocation();
  const storeQuery = useGetStore();
  useEffect(() => { if (storeQuery.data?.currency) window.localStorage.setItem('gadget-store-currency', storeQuery.data.currency); }, [storeQuery.data?.currency]);
  const cartQuery = useGetCart({ cartToken });
  const cats = useListCategories();
  const [search, setSearch] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setLocation(`/category/all?q=${encodeURIComponent(search.trim())}`);
  };
  return <>
    <div className="topline"><div className="page-shell topline-inner"><span><ShieldCheck size={14} /> Genuine devices. Clear pricing. Real support.</span><Link href="/support">Need help? Talk to our team <ArrowUpRight size={13} /></Link></div></div>
    <header className="store-header">
      <div className="page-shell header-main">
        <button className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle navigation" data-testid="button-menu"><Menu /></button>
        <Link href="/" className="brand-lockup" data-testid="link-store-home"><span className="brand-mark">G</span><span><b>{storeQuery.data?.name || 'Gadget Store'}</b><small>GOOD TECH. NO GUESSWORK.</small></span></Link>
        <form className="searchbar" onSubmit={submit} role="search">
          <Search size={17} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search phones, laptops, accessories…" aria-label="Search products" data-testid="input-search" /><button type="submit" aria-label="Submit search" data-testid="button-search"><ArrowRight size={17} /></button>
        </form>
         <div className="header-actions"><Link href="/support" className="header-support" data-testid="link-support"><Headphones size={19} /><span>Support</span></Link><Link href="/wishlist" className="header-support" data-testid="link-wishlist"><Heart size={18} /><span>Saved</span></Link><Link href="/cart" className="cart-link" data-testid="link-cart"><ShoppingBag size={19} /><span>Bag</span><b data-testid="text-cart-count">{cartQuery.data?.itemCount ?? 0}</b></Link>{authEnabled && <Show when="signed-in"><LogoutButton className="header-logout" icon /></Show>}</div>
      </div>
      <nav className={`category-nav ${menuOpen ? 'open' : ''}`} aria-label="Product categories">
        <div className="page-shell category-inner">
          <Link href="/category/all" data-testid="link-category-all">Shop all</Link>
          {cats.data?.map((c) => <Link key={c.id} href={`/category/${c.slug}`} data-testid={`link-category-${c.slug}`}>{c.name}</Link>)}
          <Link href="/support" className="nav-help">Help & order tracking <ArrowUpRight size={13} /></Link>
           {authEnabled && <Show when="signed-in"><AdminModeLink /></Show>}
        </div>
      </nav>
    </header>
    <div className="page-shell store-backbar"><HistoryBackButton /></div>
  </>;
}
// Only render where Clerk is available and someone is signed in.
function LogoutButton({ className, icon = false }: { className: string; icon?: boolean }) {
  const { signOut } = useClerk();
  const cancel = useCancelAdminAccess();
  const [pending, setPending] = useState(false);
  const logout = async () => {
    setPending(true);
    // End the emailed-code admin session too; sign out even if that fails.
    await cancel.mutateAsync(undefined).catch(() => {});
    await signOut({ redirectUrl: basePath || '/' }).catch(() => setPending(false));
  };
  return <button type="button" className={className} onClick={logout} disabled={pending} aria-label="Log out" data-testid="button-logout">{icon && <LogOut size={18} />}<span>{pending ? 'Logging out…' : 'Log out'}</span></button>;
}
function AdminModeLink() {
  const access = useGetAdminAccessStatus();
  if (!access.data?.emailMasked) return null;
  return <Link href="/admin" className="nav-help" data-testid="link-admin-mode">Admin Mode <ArrowUpRight size={13} /></Link>;
}
function HistoryBackButton({ fallback = '/' }: { fallback?: string }) {
  const [, setLocation] = useLocation();
  return <button type="button" className="history-back-button" onClick={() => {
    if (window.history.length > 1) window.history.back();
    else setLocation(fallback);
  }} aria-label="Go back" data-testid="button-history-back"><ArrowLeft size={16} /><span>Back</span></button>;
}
function StoreFooter() {
  const store = useGetStore();
  return <footer className="store-footer"><div className="page-shell footer-grid"><div><Link href="/" className="brand-lockup"><span className="brand-mark">G</span><span><b>{store.data?.name || 'Gadget Store'}</b><small>GOOD TECH. NO GUESSWORK.</small></span></Link><p>{store.data?.description || 'A dependable place to find your next device.'}</p></div><div><span className="eyebrow">Explore</span><Link href="/category/all">All products</Link><Link href="/wishlist">Saved items</Link><Link href="/cart">Your bag</Link><Link href="/support">Customer support</Link><Link href="/privacy-policy">Privacy policy</Link></div><div><span className="eyebrow">We’re here to help</span><p>Questions about a product or order?</p><Link href="/support">Start a support conversation <ArrowRight size={14} /></Link>{store.data?.supportEmail && <a href={`mailto:${store.data.supportEmail}`}>{store.data.supportEmail}</a>}{store.data?.businessPhone && <a href={`tel:${store.data.businessPhone}`}>{store.data.businessPhone}</a>}</div></div><div className="page-shell footer-bottom"><span>© {new Date().getFullYear()} {store.data?.name || 'Gadget Store'}</span><span>Genuine products. Honest service.</span></div></footer>;
}
function StoreShell({ children }: { children: ReactNode }) {
  return <div className="store-shell"><StoreHeader /><main>{children}</main><StoreFooter /></div>;
}
function ProductCard({ product }: { product: Product }) {
  const queryClient = useQueryClient();
  const store = useGetStore();
  const add = useAddCartItem();
  const save = useAddWishlistItem();
  const [, setLocation] = useLocation();
  const addOne = () => add.mutate({ data: { cartToken, productId: product.id, quantity: 1 } }, {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: getGetCartQueryKey({ cartToken }) });
      setLocation('/cart');
    },
  });
  const saveOne = () => save.mutate({ data: { wishlistToken, productId: product.id } }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetWishlistQueryKey({ wishlistToken }) }) });
  return <article className="product-card fade-up" data-testid={`card-product-${product.id}`}>
    <Link href={`/product/${product.slug}`} className="product-visual" data-testid={`link-product-${product.id}`}><Image src={product.imageUrl || product.images?.[0]} alt={product.name} className="product-image" />{product.featured && <span className="product-flag">Store pick</span>}<span className="product-view">View details <ArrowUpRight size={14} /></span></Link>
    <div className="product-meta"><span>{product.brand} <i>·</i> {human(product.condition)}</span><span className={product.stock > 0 ? 'stock-ok' : 'stock-out'}>{product.stock > 0 ? 'In stock' : 'Out of stock'}</span></div>
    <Link href={`/product/${product.slug}`} className="product-name" data-testid={`text-product-name-${product.id}`}>{product.name}</Link>
    <div className="product-bottom"><strong data-testid={`text-price-${product.id}`}>{formatMoney(product.priceMinor, store.data?.currency)}</strong><span className="product-actions"><button onClick={saveOne} disabled={save.isPending} aria-label={`Save ${product.name}`} className="quick-add" data-testid={`button-save-${product.id}`}><Heart size={16} /></button><button onClick={addOne} disabled={!product.stock || add.isPending} aria-label={`Add ${product.name} to bag`} className="quick-add" data-testid={`button-add-${product.id}`}>{add.isPending ? <LoaderCircle className="spin" size={17} /> : <Plus size={18} />}</button></span></div>
    {add.isError && <p className="inline-error">{errorText(add.error)}</p>}
  </article>;
}
function ProductGrid({ items, empty = 'No products match this selection.' }: { items?: Product[]; empty?: string }) {
  const verified = items?.filter((product) => product.published && Boolean(product.imageUrl || product.images?.length));
  if (!verified?.length) return <div className="empty-panel"><Box size={26} /><h3>Nothing on this shelf yet</h3><p>{empty}</p></div>;
  return <div className="product-grid">{verified.map((product) => <ProductCard key={product.id} product={product} />)}</div>;
}
function HomePage() {
  const products = useListProducts({ sort: 'featured', page: 1, pageSize: 8 });
  const categories = useListCategories();
  const store = useGetStore();
  return <StoreShell>
    <section className="hero page-shell">
      <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-dot" /> A better way to buy tech</div><h1>Good tech.<br /><em>No guesswork.</em></h1><p>Genuine phones, computers and essentials—priced clearly and backed by people who know their stuff.</p><div className="hero-actions"><Link href="/category/all" className="button button-gold" data-testid="link-browse-products">Browse the collection <ArrowRight size={16} /></Link><Link href="/support" className="text-link">Ask us anything <ArrowUpRight size={15} /></Link></div><div className="hero-assurance"><span><BadgeCheck size={17} /> Verified genuine</span><span><Truck size={17} /> Delivery across Nigeria</span></div></div>
       <div className="hero-art"><img src={`${basePath}/images/gadget-store-cover.jpg`} alt="Smartphone, laptop, tablet, headphones, earbuds and smartwatch arranged for the Gadget Store collection" className="hero-cover-image" /><div className="hero-art-top"><span>PHONES · COMPUTING · AUDIO</span></div><div className="hero-note"><span className="eyebrow">A store you can trust</span><b>Every detail, upfront.</b><span>Condition · stock · delivery · support</span></div><div className="hero-index">GOOD TECH <span>·</span> REAL SUPPORT</div></div>
    </section>
    <div className="trust-strip"><div className="page-shell trust-inner"><span><ShieldCheck /> Only genuine products</span><span><CreditCard /> No hidden checkout fees</span><span><MessageCircle /> Support right here in store</span><span><LockKeyhole /> Private order tracking</span></div></div>
    <section className="page-shell section-block category-section"><div className="section-heading"><div><span className="eyebrow">Find your next thing</span><h2>Shop by <em>category</em></h2></div><Link href="/category/all" className="text-link">All products <ArrowRight size={15} /></Link></div><div className="category-tiles">{categories.isLoading ? <div className="skeleton skeleton-block" /> : categories.data?.length ? categories.data.map((cat, i) => <Link href={`/category/${cat.slug}`} key={cat.id} className={`category-tile category-tone-${i % 4}`} data-testid={`tile-category-${cat.slug}`}><Image src={cat.imageUrl || categoryCover(cat.slug, cat.name)} alt={`${cat.name} category`} className="category-image" /><span className="category-tile-copy"><small>Explore</small><b>{cat.name}</b></span><ArrowUpRight size={17} className="category-arrow" /></Link>) : <div className="empty-panel">Categories are unavailable right now.</div>}</div>{categories.isError && <Notice kind="error">Categories could not be loaded.</Notice>}</section>
    <section className="featured-section"><div className="page-shell"><div className="section-heading"><div><span className="eyebrow">Chosen with care</span><h2>Worth a closer <em>look</em></h2></div><Link href="/category/all?sort=featured" className="text-link">See the full collection <ArrowRight size={15} /></Link></div>{products.isLoading ? <Loading label="Finding the good stuff" /> : products.isError ? <QueryError error={products.error} retry={() => products.refetch()} /> : <ProductGrid items={products.data?.items} />}</div></section>
    <section className="service-band page-shell"><div><span className="eyebrow">Buying should feel simple</span><h2>Clarity before<br /><em>checkout.</em></h2><p>We show you what’s in stock, what it costs, and what happens next. If something’s unclear, our team is one message away.</p><Link href="/support" className="button button-dark">Meet customer support <ArrowRight size={15} /></Link></div><div className="service-steps"><div><span>01</span><b>Choose with confidence</b><p>Real product details and honest condition notes.</p></div><div><span>02</span><b>Know the full amount</b><p>Delivery is shown before your order is placed.</p></div><div><span>03</span><b>Keep in the loop</b><p>Track your order privately with your order link.</p></div></div></section>
    {store.isError && <div className="page-shell"><Notice kind="error">Store details are temporarily unavailable. Browse the catalog while we reconnect.</Notice></div>}
  </StoreShell>;
}
function CatalogPage() {
  const [match, params] = useRoute('/category/:slug');
  const slug = match ? params?.slug || 'all' : 'all';
  const currentUrl = new URL(window.location.href);
  const [q, setQ] = useState(currentUrl.searchParams.get('q') || '');
  const [sort, setSort] = useState(currentUrl.searchParams.get('sort') || 'featured');
  const [location, setLocation] = useLocation();
  const category = useListCategories();
  const cat = category.data?.find((item) => item.slug === slug);
  const request = useMemo(() => ({ ...(slug !== 'all' ? { category: slug } : {}), ...(q.trim() ? { q: q.trim() } : {}), sort: sort as 'featured' | 'newest' | 'price-asc' | 'price-desc', page: 1, pageSize: 48 }), [slug, q, sort]);
  const list = useListProducts(request);
  const submit = (e: FormEvent) => { e.preventDefault(); setLocation(`/category/${slug}?q=${encodeURIComponent(q)}&sort=${sort}`); };
  return <StoreShell><div className="page-shell catalog-page"><div className="crumbs"><Link href="/">Home</Link><span>/</span><span>{cat?.name || (slug === 'all' ? 'All products' : human(slug))}</span></div><div className="catalog-title"><div><span className="eyebrow">The collection</span><h1>{cat?.name || (slug === 'all' ? 'All products' : human(slug))}</h1><p>{cat?.description || 'Devices and essentials, selected for everyday use.'}</p></div><span className="catalog-total">{list.data?.total ?? '—'} items</span></div>
    <form className="catalog-controls" onSubmit={submit}><label className="catalog-search"><Search size={17} /><input aria-label="Search this collection" placeholder="Search this collection" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-catalog-search" /></label><label className="sort-control"><span>Sort by</span><select value={sort} onChange={(e) => { setSort(e.target.value); setLocation(`/category/${slug}?q=${encodeURIComponent(q)}&sort=${e.target.value}`); }} data-testid="select-sort"><option value="featured">Featured</option><option value="newest">Newest</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option></select><ChevronDown size={14} /></label><button className="button button-dark button-small" type="submit" data-testid="button-filter">Search</button></form>
    <div className="catalog-layout"><aside className="catalog-aside"><span className="eyebrow">Browse</span><Link href="/category/all" className={slug === 'all' ? 'active' : ''}>All products <ArrowRight size={13} /></Link>{category.data?.map((item) => <Link key={item.id} href={`/category/${item.slug}`} className={slug === item.slug ? 'active' : ''}>{item.name}</Link>)}<div className="aside-promise"><ShieldCheck size={20} /><b>Only genuine gear</b><span>We stand behind what we sell.</span></div></aside><div className="catalog-results">{list.isLoading ? <Loading label="Loading catalog" /> : list.isError ? <QueryError error={list.error} retry={() => list.refetch()} /> : <ProductGrid items={list.data?.items} empty="Try a different search or choose another category." />}</div></div>
  </div></StoreShell>;
}
function ProductPage() {
  const [, params] = useRoute('/product/:slug');
  const slug = params?.slug || '';
  const product = useGetProduct(slug);
  const store = useGetStore();
  const reviews = useListProductReviews(slug);
  const createReview = useCreateProductReview();
  const cart = useAddCartItem();
  const save = useAddWishlistItem();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const [activeImage, setActiveImage] = useState('');
  const [reviewForm, setReviewForm] = useState({ customerName: '', email: '', rating: 5, title: '', body: '' });
  const [reviewSent, setReviewSent] = useState(false);
  const add = () => product.data && cart.mutate({ data: { cartToken, productId: product.data.id, quantity: 1 } }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getGetCartQueryKey({ cartToken }) }); setLocation('/cart'); } });
  const toggleSave = () => product.data && save.mutate({ data: { wishlistToken, productId: product.data.id } }, { onSuccess: () => qc.invalidateQueries({ queryKey: getGetWishlistQueryKey({ wishlistToken }) }) });
  if (product.isLoading) return <StoreShell><div className="page-shell"><Loading label="Loading product details" /></div></StoreShell>;
  if (product.isError || !product.data) return <StoreShell><div className="page-shell"><QueryError error={product.error} retry={() => product.refetch()} /></div></StoreShell>;
  const item = product.data;
  if (!item.published || !(item.imageUrl || item.images?.some(Boolean))) return <StoreShell><div className="page-shell"><div className="empty-panel catalog-page"><Box size={26} /><h2>This product is not available to browse</h2><p>Only published items with verified product images appear in the public catalog.</p><Link href="/category/all" className="button button-dark">Browse available products <ArrowRight size={15} /></Link></div></div></StoreShell>;
  const gallery = [...new Set([item.imageUrl, ...(item.images || [])].filter(Boolean))];
  const shownImage = gallery.includes(activeImage) ? activeImage : gallery[0];
  return <StoreShell><div className="page-shell detail-page"><div className="crumbs"><Link href="/">Home</Link><span>/</span><Link href={`/category/${item.categorySlug}`}>{item.category}</Link><span>/</span><span>{item.name}</span></div><div className="detail-grid"><div><div className="detail-image-wrap">{shownImage ? <Image src={shownImage} alt={item.name} className="detail-image" /> : <div className="image-honest-empty">Product images are not available.</div>}<span className="detail-condition">{human(item.condition)} condition</span></div>{gallery.length > 1 && <div className="gallery-thumbs" aria-label="Product images">{gallery.map((image, index) => <button key={image} aria-label={`View image ${index + 1}`} className={shownImage === image ? 'active' : ''} onClick={() => setActiveImage(image)} data-testid={`button-gallery-${index}`}><Image src={image} alt={`${item.name}, image ${index + 1}`} /></button>)}</div>}</div><section className="detail-info"><span className="eyebrow">{item.brand} · {item.category}</span><h1>{item.name}</h1><p className="detail-description">{item.description}</p><div className="detail-price">{formatMoney(item.priceMinor, store.data?.currency)}{item.compareAtMinor && item.compareAtMinor > item.priceMinor ? <del>{formatMoney(item.compareAtMinor, store.data?.currency)}</del> : null}</div><div className="availability"><span className={item.stock > 0 ? 'status-dot' : 'status-dot unavailable'} />{item.stock > 0 ? `${item.stock} available` : 'Currently out of stock'}</div><div className="detail-actions"><button className="button button-dark button-wide" onClick={add} disabled={!item.stock || cart.isPending} data-testid="button-add-to-cart">{cart.isPending ? 'Adding to your bag…' : <><ShoppingBag size={17} /> Add to bag</>}</button><button className="button button-light wishlist-action" onClick={toggleSave} disabled={save.isPending} data-testid="button-save-product"><Heart size={16} /> Save</button></div>{(cart.isError || save.isError) && <Notice kind="error">{errorText(cart.error || save.error)}</Notice>}<p className="price-note"><LockKeyhole size={15} /> Clear pricing at every step. Online payment is not connected.</p><div className="detail-guarantees"><span><BadgeCheck /> Genuine item</span><span><Truck /> Delivery options at checkout</span><span><Headphones /> In-store support</span></div>{item.specifications?.length > 0 && <div className="spec-section"><h2>Specifications</h2><dl>{item.specifications.map((spec, i) => <div key={`${spec.label}-${i}`}><dt>{spec.label}</dt><dd>{spec.value}</dd></div>)}</dl></div>}</section></div><section className="reviews-section"><div className="section-heading"><div><span className="eyebrow">Customer notes</span><h2>Reviews <em>{reviews.data?.reviewCount ? `(${reviews.data.reviewCount})` : ''}</em></h2></div>{reviews.data?.averageRating ? <span className="review-average"><Star size={16} /> {reviews.data.averageRating.toFixed(1)} / 5</span> : null}</div>{reviews.isLoading ? <Loading label="Loading customer reviews" /> : reviews.isError ? <QueryError error={reviews.error} retry={() => reviews.refetch()} /> : reviews.data?.items.length ? <div className="review-list">{reviews.data.items.map((review) => <article className="review-card" key={review.id} data-testid={`review-${review.id}`}><div className="review-card-head"><strong>{review.customerName}</strong><span>{Array.from({ length: 5 }, (_, i) => <Star key={i} size={13} fill={i < review.rating ? 'currentColor' : 'none'} />)}</span><time>{new Date(review.createdAt).toLocaleDateString()}</time></div><h3>{review.title}</h3><p>{review.body}</p>{review.verifiedPurchase && <small className="verified-note">Verified purchase</small>}{review.storeReply && <div className="store-reply"><b>Store response</b><p>{review.storeReply}</p></div>}</article>)}</div> : <div className="empty-panel"><h3>No reviews yet</h3><p>Be the first to share your experience with this device.</p></div>}<form className="review-form" onSubmit={(event) => { event.preventDefault(); createReview.mutate({ slug, data: reviewForm }, { onSuccess: () => { setReviewSent(true); setReviewForm({ customerName: '', email: '', rating: 5, title: '', body: '' }); qc.invalidateQueries({ queryKey: getListProductReviewsQueryKey(slug) }); } }); }}><h3>Write a review</h3><div className="form-two"><Field label="Your name"><input required minLength={2} value={reviewForm.customerName} onChange={(e) => setReviewForm({ ...reviewForm, customerName: e.target.value })} data-testid="input-review-name" /></Field><Field label="Email"><input required type="email" value={reviewForm.email} onChange={(e) => setReviewForm({ ...reviewForm, email: e.target.value })} data-testid="input-review-email" /></Field></div><div className="form-two"><Field label="Rating"><select value={reviewForm.rating} onChange={(e) => setReviewForm({ ...reviewForm, rating: Number(e.target.value) })} data-testid="select-review-rating">{[5,4,3,2,1].map((rate) => <option key={rate} value={rate}>{rate} out of 5</option>)}</select></Field><Field label="Review title"><input required maxLength={160} value={reviewForm.title} onChange={(e) => setReviewForm({ ...reviewForm, title: e.target.value })} data-testid="input-review-title" /></Field></div><Field label="Your review"><textarea required minLength={8} rows={4} value={reviewForm.body} onChange={(e) => setReviewForm({ ...reviewForm, body: e.target.value })} data-testid="input-review-body" /></Field>{reviewSent && <Notice kind="success">Your review was received and is awaiting moderation.</Notice>}{createReview.isError && <Notice kind="error">{errorText(createReview.error)}</Notice>}<button className="button button-dark" disabled={createReview.isPending} data-testid="button-submit-review">{createReview.isPending ? 'Submitting…' : 'Submit review'}</button></form></section></div></StoreShell>;
}
function CartPage() {
  const qc = useQueryClient();
  const query = useGetCart({ cartToken });
  const update = useUpdateCartItem();
  const remove = useRemoveCartItem();
  const refresh = () => qc.invalidateQueries({ queryKey: getGetCartQueryKey({ cartToken }) });
  const change = (itemId: number, quantity: number) => update.mutate({ itemId, data: { quantity }, params: { cartToken } }, { onSuccess: refresh });
  const deleteItem = (id: number) => remove.mutate({ itemId: id, params: { cartToken } }, { onSuccess: refresh });
  return <StoreShell><div className="page-shell cart-page"><div className="page-heading"><span className="eyebrow">Your selection</span><h1>Your bag</h1><p>Items and prices are checked again when you place your order.</p></div>{query.isLoading ? <Loading label="Loading your server cart" /> : query.isError ? <QueryError error={query.error} retry={() => query.refetch()} /> : !query.data?.items.length ? <div className="empty-cart"><div className="empty-cart-icon"><ShoppingBag size={30} /></div><h2>Your bag is taking a breather</h2><p>When you find something you like, it’ll be waiting here.</p><Link href="/category/all" className="button button-dark" data-testid="link-empty-cart-browse">Browse products <ArrowRight size={15} /></Link></div> : <div className="cart-grid"><div className="cart-items">{query.data.items.map((item) => <article className="cart-row" key={item.id} data-testid={`row-cart-item-${item.id}`}><Link href={`/product/${item.productSlug}`}><Image src={item.imageUrl} alt={item.name} className="cart-image" /></Link><div className="cart-item-info"><Link href={`/product/${item.productSlug}`} className="cart-item-name">{item.name}</Link><span>{formatMoney(item.unitPriceMinor)} each</span><div className="quantity-stepper"><button onClick={() => change(item.id, Math.max(1, item.quantity - 1))} disabled={item.quantity <= 1 || update.isPending} aria-label="Decrease quantity" data-testid={`button-quantity-decrease-${item.id}`}><Minus size={14} /></button><span data-testid={`text-quantity-${item.id}`}>{item.quantity}</span><button onClick={() => change(item.id, Math.min(item.stock, item.quantity + 1))} disabled={item.quantity >= item.stock || update.isPending} aria-label="Increase quantity" data-testid={`button-quantity-increase-${item.id}`}><Plus size={14} /></button></div></div><div className="cart-item-end"><b>{formatMoney(item.lineTotalMinor)}</b><button className="remove-link" onClick={() => deleteItem(item.id)} disabled={remove.isPending} data-testid={`button-remove-${item.id}`}>Remove</button></div></article>)}</div><aside className="order-summary"><span className="eyebrow">Order summary</span><div><span>Subtotal · {query.data.itemCount} items</span><b>{formatMoney(query.data.subtotalMinor)}</b></div><p>Delivery is calculated and shown before your order is created.</p><div className="summary-total"><span>Subtotal</span><strong>{formatMoney(query.data.subtotalMinor)}</strong></div><Link href="/checkout" className="button button-dark button-wide" data-testid="link-checkout">Continue to checkout <ArrowRight size={16} /></Link><Link href="/category/all" className="text-link centered">Continue shopping</Link></aside></div>}{(update.isError || remove.isError) && <Notice kind="error">{errorText(update.error || remove.error)}</Notice>}</div></StoreShell>;
}
function WishlistPage() {
  const queryClient = useQueryClient();
  const wishlist = useGetWishlist({ wishlistToken });
  const remove = useRemoveWishlistItem();
  const deleteItem = (id: number) => remove.mutate({ productId: id, params: { wishlistToken } }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetWishlistQueryKey({ wishlistToken }) }) });
  return <StoreShell><div className="page-shell catalog-page"><div className="page-heading"><span className="eyebrow">Your private list</span><h1>Saved for later</h1><p>Items saved on this device, ready when you are.</p></div>{wishlist.isLoading ? <Loading label="Loading your saved products" /> : wishlist.isError ? <QueryError error={wishlist.error} retry={() => wishlist.refetch()} /> : wishlist.data?.items.length ? <div className="wishlist-grid">{wishlist.data.items.filter((item) => item.published && (item.imageUrl || item.images?.length)).map((product) => <article className="wishlist-row" key={product.id} data-testid={`wishlist-item-${product.id}`}><Link href={`/product/${product.slug}`} className="wishlist-image"><Image src={product.imageUrl || product.images?.[0]} alt={product.name} /></Link><div><span className="eyebrow">{product.brand} · {human(product.condition)}</span><Link href={`/product/${product.slug}`} className="wishlist-name">{product.name}</Link><strong>{formatMoney(product.priceMinor)}</strong><span className={product.stock ? 'stock-ok' : 'stock-out'}>{product.stock ? `${product.stock} in stock` : 'Out of stock'}</span></div><button className="text-link" onClick={() => deleteItem(product.id)} disabled={remove.isPending} data-testid={`button-remove-saved-${product.id}`}>Remove</button></article>)}</div> : <div className="empty-cart"><div className="empty-cart-icon"><Heart size={28} /></div><h2>Your saved list is empty</h2><p>Save a product to keep it close for later.</p><Link href="/category/all" className="button button-dark">Explore products <ArrowRight size={15} /></Link></div>}{remove.isError && <Notice kind="error">{errorText(remove.error)}</Notice>}</div></StoreShell>;
}
function CheckoutPage() {
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const cart = useGetCart({ cartToken });
  const store = useGetStore();
  const order = useCreateOrder();
  const [values, setValues] = useState({ customerName: '', email: '', phone: '', address: '', deliveryNote: '' });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    order.mutate({ data: { cartToken, ...values } }, { onSuccess: (receipt) => {
      window.sessionStorage.setItem(`gadget-order-${receipt.orderNumber}`, receipt.accessToken);
      qc.invalidateQueries({ queryKey: getGetCartQueryKey({ cartToken }) });
      if (receipt.paymentUrl) {
        window.location.assign(receipt.paymentUrl);
        return;
      }
      setLocation(`/order/${receipt.orderNumber}`);
    } });
  };
  const deliveryFee = store.data?.deliveryFeeMinor ?? 0;
  const paymentEnabled = store.data?.paymentEnabled ?? false;
  return <StoreShell><div className="page-shell checkout-page"><div className="page-heading"><span className="eyebrow">One final detail</span><h1>Checkout</h1><p>We’ll confirm the order and share your private tracking link.</p></div>{cart.isLoading ? <Loading label="Checking your bag" /> : cart.isError ? <QueryError error={cart.error} retry={() => cart.refetch()} /> : !cart.data?.items.length ? <div className="empty-panel"><h2>Your bag is empty</h2><Link href="/category/all" className="text-link">Browse products <ArrowRight size={15} /></Link></div> : <div className="checkout-grid"><form className="checkout-form" onSubmit={submit}><div className="checkout-section"><h2>Contact details</h2><div className="form-two"><Field label="Full name"><input required minLength={2} value={values.customerName} onChange={(e) => setValues({ ...values, customerName: e.target.value })} data-testid="input-customer-name" /></Field><Field label="Email"><input type="email" required value={values.email} onChange={(e) => setValues({ ...values, email: e.target.value })} data-testid="input-customer-email" /></Field></div><Field label="Phone number"><input type="tel" required minLength={7} value={values.phone} onChange={(e) => setValues({ ...values, phone: e.target.value })} placeholder="+234…" data-testid="input-customer-phone" /></Field></div><div className="checkout-section"><h2>Delivery address</h2><Field label="Full address"><textarea required minLength={5} rows={3} value={values.address} onChange={(e) => setValues({ ...values, address: e.target.value })} placeholder="Street, area, city and state" data-testid="input-delivery-address" /></Field><Field label="Delivery note (optional)"><input value={values.deliveryNote} onChange={(e) => setValues({ ...values, deliveryNote: e.target.value })} placeholder="Anything the delivery team should know?" data-testid="input-delivery-note" /></Field></div><Notice kind="info"><CreditCard size={18} /><span>{paymentEnabled ? <><b>Secure Paystack checkout.</b> Payment is verified by the store before an order can be fulfilled.</> : <><b>Online payment is not connected.</b> Submitting creates an unpaid order request; it does not charge you or mark payment as successful.</>}</span></Notice>{order.isError && <Notice kind="error">{errorText(order.error)}</Notice>}<button type="submit" className="button button-dark button-wide" disabled={order.isPending} data-testid="button-place-order">{order.isPending ? 'Creating your order…' : paymentEnabled ? <>Continue to secure payment <ArrowRight size={16} /></> : <>Place order — payment pending <ArrowRight size={16} /></>}</button></form><aside className="order-summary checkout-summary"><span className="eyebrow">Your order</span>{cart.data.items.map((item) => <div className="summary-item" key={item.id}><Image src={item.imageUrl} alt={item.name} className="summary-thumb" /><span>{item.name}<small>Qty {item.quantity}</small></span><b>{formatMoney(item.lineTotalMinor)}</b></div>)}<div><span>Subtotal</span><b>{formatMoney(cart.data.subtotalMinor)}</b></div><div><span>Delivery fee</span><b>{store.isLoading ? 'Loading…' : formatMoney(deliveryFee, store.data?.currency)}</b></div><div className="summary-total"><span>Order total</span><strong>{formatMoney(cart.data.subtotalMinor + deliveryFee, store.data?.currency)}</strong></div><p>{paymentEnabled ? 'You’ll complete payment on Paystack. The store verifies the result before fulfilment.' : 'Payment is not taken online. The store will confirm delivery arrangements before fulfilment.'}</p></aside></div>}</div></StoreShell>;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
function PrivateOrderPage() {
  const [, params] = useRoute('/order/:orderNumber');
  const number = params?.orderNumber || '';
  const [accessToken, setAccessToken] = useState(() => window.sessionStorage.getItem(`gadget-order-${number}`) || '');
  const [manual, setManual] = useState('');
  const qc = useQueryClient();
  const verifyPayment = useVerifyPaystackPayment();
  const paymentReference = new URLSearchParams(window.location.search).get('reference') || '';
  const verificationStarted = useRef('');
  useEffect(() => {
    if (!paymentReference || !accessToken || verificationStarted.current === paymentReference) return;
    verificationStarted.current = paymentReference;
    verifyPayment.mutate({ data: { reference: paymentReference } }, {
      onSuccess: async (result) => {
        await qc.invalidateQueries({ queryKey: getGetOrderQueryKey(number, { accessToken }) });
        if (result.paid) {
          window.history.replaceState(null, '', `${basePath}/order/${encodeURIComponent(number)}`);
        }
      },
    });
  }, [paymentReference, accessToken, number, qc, verifyPayment.mutate]);
  const order = useGetOrder(number, { accessToken }, { query: { enabled: !!accessToken, queryKey: getGetOrderQueryKey(number, { accessToken }) } });
  if (!accessToken) return <StoreShell><div className="page-shell private-page"><div className="private-card"><LockKeyhole size={28} /><span className="eyebrow">Private order access</span><h1>Track your order</h1><p>Enter the private access token from your order confirmation to view its status. Order numbers alone don’t reveal order details.</p><form onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { window.sessionStorage.setItem(`gadget-order-${number}`, manual.trim()); setAccessToken(manual.trim()); } }}><Field label="Order access token"><input value={manual} onChange={(e) => setManual(e.target.value)} required minLength={32} data-testid="input-order-access-token" /></Field><button className="button button-dark button-wide" data-testid="button-track-order">View order <ArrowRight size={15} /></button></form><Link className="text-link" href="/support">Need help? Contact support</Link></div></div></StoreShell>;
  return <StoreShell><div className="page-shell order-page">
    {order.isLoading ? <Loading label="Finding your order" /> : order.isError ? <QueryError error={order.error} retry={() => order.refetch()} /> : order.data ? <>
      <div className="order-success"><span className="order-success-mark"><Check size={23} /></span><span className="eyebrow">Order received</span><h1>Thank you. We’ve got it.</h1><p>{order.data.paymentStatus === 'paid' ? 'Your payment is confirmed. We’ll keep you updated as the order moves forward.' : 'Your order is recorded, but payment has not been made.'}</p></div>
      <div className="order-number-card"><span>Order number</span><strong data-testid="text-order-number">{order.data.orderNumber}</strong><span className="status-pill">{human(order.data.status)}</span></div>
      {paymentReference && <Notice kind={verifyPayment.isError ? 'error' : verifyPayment.data?.paid ? 'success' : 'info'}><span>{verifyPayment.isPending ? 'Confirming your Paystack payment securely…' : verifyPayment.isError ? errorText(verifyPayment.error) : verifyPayment.data?.message || 'Checking the payment status with Paystack.'}</span>{!verifyPayment.isPending && !verifyPayment.data?.paid && <button className="table-action" onClick={() => verifyPayment.mutate({ data: { reference: paymentReference } })} data-testid="button-retry-payment-verification">Check payment again</button>}</Notice>}
      <Notice kind={order.data.paymentStatus === 'paid' ? 'success' : 'info'}><CreditCard size={18} /><span><b>{order.data.paymentStatus === 'paid' ? 'Payment confirmed.' : 'Payment is pending.'}</b> {order.data.paymentMessage}</span></Notice>
      <Notice kind={order.data.emailNotificationStatus === 'sent' ? 'success' : order.data.emailNotificationStatus === 'failed' ? 'error' : 'info'}><span>{order.data.emailNotificationStatus === 'sent' ? 'A confirmation email was accepted by Send Liberty.' : order.data.emailNotificationStatus === 'failed' ? 'The order was saved, but the confirmation email could not be delivered. Please contact support.' : 'The order was saved. Email confirmation is not configured yet.'}</span></Notice>
      <div className="tracking-card"><div className="tracking-heading"><div><span className="eyebrow">Order status</span><h2>We’ll keep you informed</h2></div><span>{new Date(order.data.createdAt).toLocaleDateString('en-NG', { dateStyle: 'medium' })}</span></div><div className="tracking-steps"><div className="tracking-step current"><i /><b>Order received</b><span>Details are with the store</span></div><div className={`tracking-step ${order.data.paymentStatus === 'paid' ? 'current' : ''}`}><i /><b>{order.data.paymentStatus === 'paid' ? 'Payment verified' : 'Payment pending'}</b><span>{order.data.paymentStatus === 'paid' ? 'Confirmed securely with Paystack' : 'Payment setup or confirmation is pending'}</span></div><div className={`tracking-step ${order.data.status === 'processing' || order.data.status === 'shipped' || order.data.status === 'delivered' ? 'current' : ''}`}><i /><b>Fulfilment</b><span>{order.data.paymentStatus === 'paid' ? 'The store can prepare your order' : 'Starts after payment confirmation'}</span></div></div><div className="tracking-total"><span>Subtotal {formatMoney(order.data.subtotalMinor, order.data.currency)} · Delivery {formatMoney(order.data.deliveryMinor, order.data.currency)}</span><strong>Total {formatMoney(order.data.totalMinor, order.data.currency)}</strong></div></div>
      <div className="order-page-actions"><Link href="/support" className="button button-dark" data-testid="link-order-support">Ask our team about this order <MessageCircle size={16} /></Link><Link href="/category/all" className="text-link">Continue browsing</Link></div>
    </> : <QueryError error={new Error('Order unavailable')} retry={() => order.refetch()} />}
  </div></StoreShell>;
}
function SupportPage() {
  const faqs = useListFaqs();
  const create = useCreateSupportTicket();
  const [, setLocation] = useLocation();
  const [form, setForm] = useState({ customerName: '', email: '', subject: '', message: '' });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ data: form }, { onSuccess: (ticket) => {
      window.sessionStorage.setItem(`gadget-ticket-${ticket.id}`, ticket.accessToken);
      setLocation(`/support/${ticket.id}`);
    } });
  };
  return <StoreShell><div className="page-shell support-page"><div className="support-intro"><span className="eyebrow">Real people, right here</span><h1>How can we <em>help?</em></h1><p>Ask us about a product, delivery or an order. Your conversation stays inside Gadget Store.</p><div><span><MessageCircle /> Private, internal support</span><span><LockKeyhole /> Only you can open your ticket</span></div></div><div className="support-layout"><section><div className="support-section-title"><span className="eyebrow">Good to know</span><h2>Common questions</h2></div>{faqs.isLoading ? <Loading label="Loading answers" /> : faqs.isError ? <QueryError error={faqs.error} retry={() => faqs.refetch()} /> : faqs.data?.length ? <div className="faq-list">{faqs.data.map((faq) => <details key={faq.id} className="faq-item" data-testid={`faq-${faq.id}`}><summary>{faq.question}<Plus size={17} /></summary><p>{faq.answer}</p></details>)}</div> : <div className="empty-panel">No answers are published yet. Send us a message and we’ll help.</div>}</section><section className="ticket-form-wrap"><span className="eyebrow">Start a conversation</span><h2>Send us a message</h2><p>We’ll create a private ticket so you can follow replies here.</p><form className="ticket-form" onSubmit={submit}><Field label="Your name"><input required minLength={2} value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} data-testid="input-support-name" /></Field><Field label="Email"><input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="input-support-email" /></Field><Field label="What’s this about?"><input required minLength={3} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Product question, delivery, order…" data-testid="input-support-subject" /></Field><Field label="Message"><textarea required minLength={2} rows={5} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} data-testid="input-support-message" /></Field>{create.isError && <Notice kind="error">{errorText(create.error)}</Notice>}<button className="button button-dark button-wide" disabled={create.isPending} data-testid="button-create-ticket">{create.isPending ? 'Sending your message…' : <>Create support ticket <ArrowRight size={16} /></>}</button><small className="privacy-note">Your ticket link is private. Keep its access token safe.</small></form></section></div></div></StoreShell>;
}
function SupportTicketPage() {
  const [, params] = useRoute('/support/:ticketId');
  const id = Number(params?.ticketId);
  const [token, setToken] = useState(() => window.sessionStorage.getItem(`gadget-ticket-${id}`) || '');
  const [manual, setManual] = useState('');
  const [message, setMessage] = useState('');
  const ticket = useGetSupportTicket(id, { accessToken: token }, { query: { enabled: !!token && Number.isFinite(id), queryKey: getGetSupportTicketQueryKey(id, { accessToken: token }) } });
  const reply = useAddSupportMessage();
  const qc = useQueryClient();
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    reply.mutate({ ticketId: id, data: { accessToken: token, message: message.trim() } }, { onSuccess: () => {
      setMessage('');
      qc.invalidateQueries({ queryKey: getGetSupportTicketQueryKey(id, { accessToken: token }) });
    } });
  };
  return <StoreShell><div className="page-shell ticket-page">{!token ? <div className="private-card"><LockKeyhole size={28} /><span className="eyebrow">Private ticket</span><h1>Open your conversation</h1><p>Use the private access token from when the ticket was created. We can’t show ticket details without it.</p><form onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { window.sessionStorage.setItem(`gadget-ticket-${id}`, manual.trim()); setToken(manual.trim()); } }}><Field label="Ticket access token"><input required minLength={32} value={manual} onChange={(e) => setManual(e.target.value)} data-testid="input-ticket-access-token" /></Field><button className="button button-dark button-wide" data-testid="button-open-ticket">Open conversation <ArrowRight size={15} /></button></form><Link href="/support" className="text-link">Back to support</Link></div> : ticket.isLoading ? <Loading label="Opening private conversation" /> : ticket.isError ? <QueryError error={ticket.error} retry={() => ticket.refetch()} /> : ticket.data ? <><div className="ticket-header"><Link href="/support" className="back-link"><ArrowLeft size={15} /> Support</Link><span className="status-pill">{human(ticket.data.status)}</span><h1>{ticket.data.subject}</h1><span>Ticket #{ticket.data.id} · Created {new Date(ticket.data.createdAt).toLocaleDateString('en-NG', { dateStyle: 'medium' })}</span>{ticket.data.unreadCount > 0 && <Notice kind="info">{ticket.data.unreadCount} unread response{ticket.data.unreadCount === 1 ? '' : 's'} from the team.</Notice>}</div><section className="conversation"><div className="conversation-top"><div><span className="eyebrow">Your conversation</span><h2>Messages</h2></div><span><LockKeyhole size={14} /> Private to you</span></div>{ticket.data.messages.length ? <div className="message-list">{ticket.data.messages.map((item) => <article key={item.id} className={`message-bubble ${item.sender === 'customer' ? 'mine' : ''}`} data-testid={`message-${item.id}`}><span>{human(item.sender)}</span><p>{item.body}</p><time>{new Date(item.createdAt).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}</time></article>)}</div> : <div className="empty-panel">No messages yet.</div>}<form className="reply-form" onSubmit={send}><textarea required rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Write a reply…" data-testid="input-ticket-reply" /><button className="button button-dark" disabled={reply.isPending || !message.trim()} data-testid="button-send-reply">{reply.isPending ? 'Sending…' : <>Send reply <ArrowRight size={15} /></>}</button></form>{reply.isError && <Notice kind="error">{errorText(reply.error)}</Notice>}</section></> : null}</div></StoreShell>;
}
function AuthUnavailable() {
  return <div className="app-config-error"><h1>Staff sign-in is not set up yet</h1><p>Add the Clerk keys to this service to turn on the admin area.</p><Link href="/">Back to the shop</Link></div>;
}
function AdminGuard({ children }: { children: ReactNode }) {
  if (!authEnabled) return <AuthUnavailable />;
  return <><Show when="signed-in"><AdminAccessGate>{children}</AdminAccessGate></Show><Show when="signed-out"><div className="admin-auth-wall"><span className="brand-mark">G</span><span className="eyebrow">Gadget Store team</span><h1>Sign in to manage your store</h1><p>Store operations are available to authorised team members.</p><Link href="/sign-in" className="button button-dark" data-testid="link-admin-sign-in">Sign in securely <ArrowRight size={15} /></Link><Link href="/" className="text-link">Return to the storefront</Link></div></Show></>;
}
function AdminAccessGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const access = useGetAdminAccessStatus();
  const publicStore = useGetStore();
  const request = useRequestAdminAccessCode();
  const verify = useVerifyAdminAccessCode();
  const cancel = useCancelAdminAccess();
  const [code, setCode] = useState('');
  const [requestDetails, setRequestDetails] = useState<{ emailMasked: string; expiresAt: string; resendAfter: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const refresh = () => qc.invalidateQueries({ queryKey: getGetAdminAccessStatusQueryKey() });
  const sendCode = () => request.mutate(undefined, { onSuccess: (result) => { setRequestDetails(result); setCode(''); refresh(); } });
  const verifyCode = (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== 6) return;
    verify.mutate({ data: { code } }, { onSuccess: () => { refresh(); } });
  };
  const cancelAccess = () => cancel.mutate(undefined, { onSuccess: () => { setRequestDetails(null); setCode(''); refresh(); } });
  useEffect(() => { if (publicStore.data?.currency) window.localStorage.setItem('gadget-store-currency', publicStore.data.currency); }, [publicStore.data?.currency]);
  if (access.isLoading) return <div className="admin-auth-wall"><div className="access-skeleton" /><span className="eyebrow">Secure admin access</span><p>Checking your store access…</p></div>;
  if (access.isError) return <div className="admin-auth-wall"><CircleAlert size={28} /><h1>Access check unavailable</h1><p>{errorText(access.error)}</p><button className="button button-dark" onClick={() => access.refetch()} data-testid="button-admin-access-retry">Try again</button><LogoutButton className="text-link" /></div>;
  if (access.data?.verified && publicStore.isLoading) return <div className="admin-auth-wall"><div className="access-skeleton" /><p>Preparing store workspace…</p></div>;
  if (access.data?.verified) return <>{children}</>;
  const expired = !!requestDetails && new Date(requestDetails.expiresAt).getTime() <= now;
  const resendIn = requestDetails ? Math.max(0, Math.ceil((new Date(requestDetails.resendAfter).getTime() - now) / 1000)) : 0;
  return <div className="admin-auth-wall"><span className="brand-mark">G</span><span className="eyebrow">Additional verification</span><h1>Confirm it’s you.</h1><p>We’ll send a one-time code to the email associated with your authorised store account.</p>{!requestDetails ? <button className="button button-dark" onClick={sendCode} disabled={request.isPending} data-testid="button-request-admin-code">{request.isPending ? 'Requesting code…' : 'Email me a verification code'}</button> : <form className="admin-code-form" onSubmit={verifyCode}><p>Code sent to <strong>{requestDetails.emailMasked}</strong></p>{expired && <Notice kind="error">This code has expired. Request another code to continue.</Notice>}<Field label="Six-digit verification code"><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required data-testid="input-admin-verification-code" /></Field>{verify.isError && <Notice kind="error">{errorText(verify.error)}</Notice>}<button className="button button-dark button-wide" disabled={verify.isPending || code.length !== 6 || expired} data-testid="button-verify-admin-code">{verify.isPending ? 'Verifying…' : 'Verify and continue'}</button><div className="admin-code-actions"><button type="button" className="text-link" onClick={sendCode} disabled={request.isPending || resendIn > 0} data-testid="button-resend-admin-code">{resendIn > 0 ? `Resend in ${resendIn}s` : request.isPending ? 'Sending…' : 'Resend code'}</button><button type="button" className="text-link" onClick={cancelAccess} disabled={cancel.isPending} data-testid="button-cancel-admin-access">Cancel</button></div></form>}{(request.isError || cancel.isError) && <Notice kind="error">{errorText(request.error || cancel.error)}</Notice>}<Link href="/" className="text-link">Return to storefront</Link><LogoutButton className="text-link" /></div>;
}
function AdminShell({ children, title, eyebrow = 'Store operations' }: { children: ReactNode; title: string; eyebrow?: string }) {
  const [location] = useLocation();
  return <div className="admin-layout">
    <aside className="admin-sidebar">
      <Link href="/" className="brand-lockup"><span className="brand-mark">G</span><span><b>Gadget Store</b><small>ADMIN WORKSPACE</small></span></Link>
      <span className="eyebrow admin-nav-label">Manage</span>
      <Link className={location === '/admin' ? 'active' : ''} href="/admin"><Activity size={17} /> Overview</Link>
      <Link className={location === '/admin/orders' ? 'active' : ''} href="/admin/orders"><Truck size={17} /> Orders</Link>
      <Link className={location === '/admin/support' ? 'active' : ''} href="/admin/support"><MessageCircle size={17} /> Support</Link>
      <Link className={location === '/admin/products' ? 'active' : ''} href="/admin/products"><Box size={17} /> Products</Link>
      <Link className={location === '/admin/categories' ? 'active' : ''} href="/admin/categories"><Box size={17} /> Categories</Link>
      <Link className={location === '/admin/customers' ? 'active' : ''} href="/admin/customers"><BadgeCheck size={17} /> Customers</Link>
      <Link className={location === '/admin/reviews' ? 'active' : ''} href="/admin/reviews"><Star size={17} /> Reviews</Link>
      <Link className={location === '/admin/settings' ? 'active' : ''} href="/admin/settings"><Settings size={17} /> Settings</Link>
      <div className="admin-sidebar-bottom"><Link href="/"><ArrowLeft size={16} /> Back to storefront</Link><span><ShieldCheck size={15} /> Protected by email verification</span></div>
    </aside>
    <main className="admin-main">
      <header className="admin-topbar">
        <div className="admin-topbar-start"><HistoryBackButton /><span>Gadget Store <span>/</span> {title}</span></div>
        <div className="admin-topbar-end"><Link href="/" className="admin-view-store">View store <ArrowUpRight size={14} /></Link><LogoutButton className="button button-light admin-logout" /></div>
      </header>
      <div className="admin-content"><div className="admin-page-title"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1></div></div>{children}</div>
    </main>
  </div>;
}
function AdminForbidden({ error, retry }: { error: unknown; retry: () => void }) {
  if (isForbidden(error)) return <div className="forbidden-panel"><LockKeyhole size={27} /><span className="eyebrow">Access restricted</span><h2>No access to this store</h2><p>Your account is signed in, but the API has not granted the required store permissions. Contact the store owner if you believe this is a mistake.</p><button className="button button-dark" onClick={retry} data-testid="button-retry-access">Check again</button></div>;
  return <QueryError error={error} retry={retry} />;
}
function AdminHome() {
  const overview = useGetAdminOverview();
  return <AdminShell title="Overview" eyebrow="A clear view of today"><div className="admin-body">{overview.isLoading ? <Loading label="Loading live store metrics" /> : overview.isError ? <AdminForbidden error={overview.error} retry={() => overview.refetch()} /> : overview.data ? <><section className="metric-grid"><Metric label="Revenue" value={formatMoney(overview.data.revenueMinor)} detail="Recorded sales" icon={<CreditCard />} /><Metric label="Orders today" value={String(overview.data.ordersToday)} detail="Created today" icon={<ShoppingBag />} /><Metric label="Pending orders" value={String(overview.data.pendingOrders)} detail="Need a next step" icon={<Truck />} /><Metric label="Products" value={String(overview.data.products)} detail={`${overview.data.lowStock} low on stock`} icon={<Box />} /></section><section className="admin-table-card"><div className="admin-table-heading"><div><span className="eyebrow">Latest activity</span><h2>Recent orders</h2></div><Link href="/admin/orders" className="text-link">All orders <ArrowRight size={15} /></Link></div><AdminOrderTable rows={overview.data.recentOrders} /></section><div className="admin-footnote"><ShieldCheck size={17} /><span>These figures come from the store API, not sample data.</span></div></> : null}</div></AdminShell>;
}
function Metric({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: ReactNode }) {
  return <article className="metric-card" data-testid={`metric-${label.toLowerCase().replaceAll(' ', '-')}`}><span className="metric-icon">{icon}</span><span className="eyebrow">{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}
function AdminOrders() {
  const query = useListAdminOrders();
  const mutation = useUpdateAdminOrder();
  const qc = useQueryClient();
  const statuses = ['pending_payment', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
  return <AdminShell title="Orders" eyebrow="Fulfilment desk"><section className="admin-table-card orders-card"><div className="admin-table-heading"><div><span className="eyebrow">Live order queue</span><h2>Every order, one clear next step</h2></div><span className="live-tag"><i /> API connected</span></div>{query.isLoading ? <Loading label="Loading live orders" /> : query.isError ? <AdminForbidden error={query.error} retry={() => query.refetch()} /> : query.data?.length ? <div className="table-scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>Placed</th><th>Payment</th><th>Total</th><th>Status</th></tr></thead><tbody>{query.data.map((row) => <tr key={row.id} data-testid={`row-admin-order-${row.id}`}><td><b>{row.orderNumber}</b></td><td>{row.customerName}<small>{row.email}</small></td><td>{new Date(row.createdAt).toLocaleDateString('en-NG', { dateStyle: 'medium' })}</td><td><span className={`status-tag ${row.paymentStatus}`}>{human(row.paymentStatus)}</span></td><td>{formatMoney(row.totalMinor, row.currency)}</td><td><select value={row.status} disabled={mutation.isPending} aria-label={`Update ${row.orderNumber} status`} data-testid={`select-order-status-${row.id}`} onChange={(e) => mutation.mutate({ orderId: row.id, data: { status: e.target.value as 'pending_payment' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' } }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListAdminOrdersQueryKey() }); qc.invalidateQueries({ queryKey: getGetAdminOverviewQueryKey() }); } })}>{statuses.map((status) => <option key={status} value={status} disabled={(row.paymentStatus !== 'paid' && status !== 'cancelled') || (row.status === 'cancelled' && status !== 'cancelled')}>{human(status)}</option>)}</select></td></tr>)}</tbody></table></div> : <div className="empty-panel">There are no orders yet.</div>}<p className="admin-footnote"><ShieldCheck size={15} /> Fulfilment stays locked until payment is verified. Cancelling an unpaid order remains available.</p>{mutation.isError && (isForbidden(mutation.error) ? <AdminForbidden error={mutation.error} retry={() => query.refetch()} /> : <Notice kind="error">{errorText(mutation.error)}</Notice>)}</section></AdminShell>;
}
function AdminSupport() {
  const list = useListAdminSupportTickets();
  const updateTicket = useUpdateAdminSupportTicket();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const ticketId = selectedId ?? list.data?.[0]?.id ?? 0;
  const ticket = useGetAdminSupportTicket(ticketId, {
    query: {
      enabled: ticketId > 0,
      queryKey: getGetAdminSupportTicketQueryKey(ticketId),
    },
  });
  const reply = useReplyAdminSupportTicket();
  const qc = useQueryClient();
  const [message, setMessage] = useState('');
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!ticketId || !message.trim()) return;
    reply.mutate({ ticketId, data: { message: message.trim() } }, {
      onSuccess: () => {
        setMessage('');
        qc.invalidateQueries({ queryKey: getGetAdminSupportTicketQueryKey(ticketId) });
        qc.invalidateQueries({ queryKey: getListAdminSupportTicketsQueryKey() });
      },
    });
  };
  return <AdminShell title="Support" eyebrow="Customer conversations">
    {list.isLoading ? <Loading label="Loading support inbox" /> : list.isError ? <AdminForbidden error={list.error} retry={() => list.refetch()} /> : <div className="admin-support-grid">
      <section className="admin-table-card support-inbox">
        <div className="admin-table-heading"><div><span className="eyebrow">Private inbox</span><h2>{list.data?.length ?? 0} conversations</h2></div></div>
        {list.data?.length ? list.data.map((item) => <button key={item.id} className={`inbox-row ${ticketId === item.id ? 'selected' : ''}`} onClick={() => setSelectedId(item.id)} data-testid={`button-support-ticket-${item.id}`}><span><b>{item.subject}</b><small>{item.customerName} · {item.email}</small></span><span className="inbox-status">{item.unreadCount > 0 && <b className="unread-count">{item.unreadCount} unread</b>}<span className="status-pill">{human(item.status)}</span></span></button>) : <div className="empty-panel">New customer conversations will appear here.</div>}
      </section>
      <section className="admin-table-card admin-thread">
        {!ticketId ? <div className="empty-panel"><MessageCircle size={26} /><h3>Select a conversation</h3><p>Choose a customer message to read and reply.</p></div> : ticket.isLoading ? <Loading label="Loading conversation" /> : ticket.isError ? <AdminForbidden error={ticket.error} retry={() => ticket.refetch()} /> : ticket.data ? <>
          <div className="thread-heading"><div><span className="eyebrow">{ticket.data.customerName} · {ticket.data.email}</span><h2>{ticket.data.subject}</h2></div><label className="support-status"><span className="sr-only">Ticket status</span><select value={ticket.data.status} disabled={updateTicket.isPending} aria-label="Update ticket status" onChange={(event) => updateTicket.mutate({ ticketId, data: { status: event.target.value as 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed' } }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getGetAdminSupportTicketQueryKey(ticketId) }); qc.invalidateQueries({ queryKey: getListAdminSupportTicketsQueryKey() }); } })} data-testid="select-admin-ticket-status">{['open','in_progress','waiting_customer','resolved','closed'].map((status) => <option key={status} value={status}>{human(status)}</option>)}</select></label></div>
          <div className="message-list">{ticket.data.messages.map((item) => <article key={item.id} className={`message-bubble ${item.sender === 'support' ? 'mine' : ''}`} data-testid={`admin-message-${item.id}`}><span>{human(item.sender)}</span><p>{item.body}</p><time>{new Date(item.createdAt).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}</time>{item.emailNotificationStatus && <small className="email-delivery-status">Email {item.emailNotificationStatus === 'sent' ? 'sent' : item.emailNotificationStatus === 'failed' ? 'failed' : 'not configured'}</small>}</article>)}</div>
          <form className="reply-form" onSubmit={send}><textarea required rows={3} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Reply to this customer…" data-testid="input-admin-support-reply" /><button className="button button-dark" disabled={reply.isPending || !message.trim()} data-testid="button-admin-support-reply">{reply.isPending ? 'Sending…' : <>Send reply <ArrowRight size={15} /></>}</button></form>
          {reply.isError && <Notice kind="error">{errorText(reply.error)}</Notice>}
          {updateTicket.isError && <Notice kind="error">{errorText(updateTicket.error)}</Notice>}
        </> : null}
      </section>
    </div>}
  </AdminShell>;
}
function AdminSettingsPage() {
  const query = useGetAdminSettings();
  const update = useUpdateAdminSettings();
  const testEmail = useSendAdminEmailTest();
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: '', description: '', currency: 'USD' as AdminStoreSettingsUpdateCurrency, deliveryFeeMinor: 0, businessPhone: '', businessAddress: '', supportEmail: '', emailFromName: '', emailFromEmail: '', paymentProvider: 'none' as 'none' | 'paystack' });
  const [saved, setSaved] = useState(false);
  const [currencyConfirmed, setCurrencyConfirmed] = useState(false);
  const currencyChanged = !!query.data && query.data.currency !== form.currency;

  useEffect(() => {
    if (!query.data) return;
    setForm({
      name: query.data.name,
      description: query.data.description,
      currency: query.data.currency as AdminStoreSettingsUpdateCurrency,
      deliveryFeeMinor: query.data.deliveryFeeMinor,
      businessPhone: query.data.businessPhone,
      businessAddress: query.data.businessAddress,
      supportEmail: query.data.supportEmail,
      emailFromName: query.data.emailFromName,
      emailFromEmail: query.data.emailFromEmail ?? '',
      paymentProvider: query.data.paymentProvider as 'none' | 'paystack',
    });
  }, [query.data]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (currencyChanged && !currencyConfirmed) return;
    setSaved(false);
    update.mutate({ data: {
      name: form.name.trim(),
      description: form.description.trim(),
      currency: form.currency,
      deliveryFeeMinor: Number(form.deliveryFeeMinor),
      businessPhone: form.businessPhone.trim(),
      businessAddress: form.businessAddress.trim(),
      supportEmail: form.supportEmail.trim(),
      emailFromName: form.emailFromName.trim(),
      emailFromEmail: form.emailFromEmail.trim() || null,
      paymentProvider: form.paymentProvider,
    } }, {
      onSuccess: (data) => {
        qc.setQueryData(getGetAdminSettingsQueryKey(), data);
        qc.setQueryData(getGetStoreQueryKey(), (old: ReturnType<typeof useGetStore>['data']) => old ? { ...old, name: data.name, description: data.description, currency: data.currency, deliveryFeeMinor: data.deliveryFeeMinor, businessPhone: data.businessPhone, businessAddress: data.businessAddress, supportEmail: data.supportEmail, paymentProvider: data.paymentProvider, paymentEnabled: data.paymentConfigured } : old);
        window.localStorage.setItem('gadget-store-currency', data.currency);
        setCurrencyConfirmed(false);
        setSaved(true);
      },
    });
  };

  return <AdminShell title="Settings" eyebrow="Store configuration">
    {query.isLoading ? <Loading label="Loading store settings" /> : query.isError ? <AdminForbidden error={query.error} retry={() => query.refetch()} /> : query.data ? <div className="admin-settings-grid">
      <section className="admin-table-card settings-card">
        <div className="admin-table-heading"><div><span className="eyebrow">Store profile</span><h2>Store details and delivery</h2></div></div>
        <form className="settings-form" onSubmit={save}>
          <Field label="Store name"><input required minLength={2} maxLength={160} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} data-testid="input-settings-store-name" /></Field>
          <Field label="Store description"><textarea maxLength={2000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} data-testid="input-settings-description" /></Field>
          <div className="form-two"><Field label="Currency"><select value={form.currency} onChange={(event) => setForm({ ...form, currency: event.target.value as AdminStoreSettingsUpdateCurrency })} data-testid="select-settings-currency"><option value="NGN">NGN</option><option value="USD">USD</option></select></Field><Field label={`Delivery fee (${form.currency})`}><input type="number" min="0" step="0.01" value={form.deliveryFeeMinor / 100} onChange={(event) => setForm({ ...form, deliveryFeeMinor: Math.round(Number(event.target.value) * 100) })} data-testid="input-settings-delivery-fee" /></Field></div>
          {currencyChanged && <div className="currency-change-warning"><Notice kind="info">Changing the store currency does not convert product prices or the delivery fee. Existing orders keep the currency recorded when they were placed.</Notice><label className="checkbox-field"><input type="checkbox" checked={currencyConfirmed} onChange={(event) => setCurrencyConfirmed(event.target.checked)} data-testid="input-confirm-currency-change" /> I understand and want to use {form.currency} for current catalog prices.</label></div>}
          <div className="form-two"><Field label="Business phone"><input value={form.businessPhone} onChange={(event) => setForm({ ...form, businessPhone: event.target.value })} data-testid="input-settings-business-phone" /></Field><Field label="Business address"><input value={form.businessAddress} onChange={(event) => setForm({ ...form, businessAddress: event.target.value })} data-testid="input-settings-business-address" /></Field></div>
          <Field label="Support inbox email"><input type="email" required value={form.supportEmail} onChange={(event) => setForm({ ...form, supportEmail: event.target.value })} data-testid="input-settings-support-email" /></Field>
           <div className="settings-actions"><button className="button button-dark" disabled={update.isPending || (currencyChanged && !currencyConfirmed)} data-testid="button-save-store-settings">{update.isPending ? 'Saving…' : 'Save store details'}</button></div>
          {update.isError && <Notice kind="error">{errorText(update.error)}</Notice>}{saved && <Notice kind="success">Store details saved.</Notice>}
        </form>
      </section>
      <section className="admin-table-card settings-card">
        <div className="admin-table-heading"><div><span className="eyebrow">Send Liberty email</span><h2>Send order and support updates</h2></div><span className={`status-tag ${query.data.emailConfigured ? 'paid' : 'pending'}`}>{query.data.emailConfigured ? 'Connected' : 'Needs setup'}</span></div>
        <form className="settings-form" onSubmit={save}>
          <Field label="Support inbox email"><input type="email" required value={form.supportEmail} onChange={(event) => setForm({ ...form, supportEmail: event.target.value })} data-testid="input-settings-support-email" /></Field>
          <Field label="Sender display name"><input required maxLength={120} value={form.emailFromName} onChange={(event) => setForm({ ...form, emailFromName: event.target.value })} data-testid="input-settings-from-name" /></Field>
          <Field label="Verified Send Liberty sender email"><input type="email" value={form.emailFromEmail} onChange={(event) => setForm({ ...form, emailFromEmail: event.target.value })} placeholder="The Gmail account connected to Send Liberty" data-testid="input-settings-from-email" /></Field>
          <p className="settings-help">Connect this sender address to Send Liberty first. Its API key stays in Replit Secrets and is never shown here.</p>
          {update.isError && <Notice kind="error">{errorText(update.error)}</Notice>}
          {saved && <Notice kind="success">Email settings saved.</Notice>}
           <div className="settings-actions"><button className="button button-dark" disabled={update.isPending || (currencyChanged && !currencyConfirmed)} data-testid="button-save-settings">{update.isPending ? 'Saving…' : 'Save email settings'}</button><button type="button" className="button button-light" disabled={testEmail.isPending || !query.data.emailConfigured} onClick={() => testEmail.mutate(undefined)} data-testid="button-send-test-email">{testEmail.isPending ? 'Sending…' : 'Send test to my admin email'}</button></div>
          {testEmail.data && <Notice kind={testEmail.data.status === 'sent' ? 'success' : 'error'}>{testEmail.data.message}</Notice>}
          {testEmail.isError && <Notice kind="error">{errorText(testEmail.error)}</Notice>}
        </form>
      </section>
      <section className="admin-table-card settings-card">
        <div className="admin-table-heading"><div><span className="eyebrow">Online checkout</span><h2>Payment provider</h2></div><span className={`status-tag ${query.data.paymentConfigured ? 'paid' : 'pending'}`}>{query.data.paymentConfigured ? 'Connected' : form.paymentProvider === 'paystack' ? 'Needs secret' : 'Not connected'}</span></div>
        <form className="settings-form" onSubmit={save}>
          <Field label="Provider"><select value={form.paymentProvider} onChange={(event) => setForm({ ...form, paymentProvider: event.target.value as 'none' | 'paystack' })} data-testid="select-settings-payment-provider"><option value="none">No online payments</option><option value="paystack">Paystack REST API</option></select></Field>
          {form.paymentProvider === 'paystack' ? <div className="settings-static-content"><p><b>API endpoint:</b> https://api.paystack.co</p><p>The server uses Paystack’s fixed API endpoint and verifies the exact amount, currency and reference before it marks an order paid. Arbitrary API URLs are not accepted.</p><Notice kind={query.data.paymentConfigured ? 'success' : 'info'}>{query.data.paymentConfigured ? 'Paystack secret is available to the backend. Save settings to enable Paystack checkout.' : <>Add <b>PAYSTACK_SECRET_KEY</b> in Replit Secrets. The secret is never stored in the database or returned to the browser.</>}</Notice></div> : <p className="settings-help">Orders remain unpaid order requests and cannot move to fulfilment until payment is verified.</p>}
          {update.isError && <Notice kind="error">{errorText(update.error)}</Notice>}
          {saved && <Notice kind="success">Payment provider settings saved.</Notice>}
          <div className="settings-actions"><button className="button button-dark" disabled={update.isPending || (currencyChanged && !currencyConfirmed)} data-testid="button-save-payment-settings">{update.isPending ? 'Saving…' : 'Save payment settings'}</button></div>
        </form>
      </section>
    </div> : null}
  </AdminShell>;
}
function AdminCategories() {
  const list = useListAdminCategories();
  const create = useCreateAdminCategory();
  const update = useUpdateAdminCategory();
  const remove = useDeleteAdminCategory();
  const qc = useQueryClient();
  const [draft, setDraft] = useState({ slug: '', name: '', description: '', imageUrl: '', active: true, sortOrder: 0 });
  const [editing, setEditing] = useState<number | null>(null);
  const save = (event: FormEvent) => {
    event.preventDefault();
    const onSuccess = () => { qc.invalidateQueries({ queryKey: getListAdminCategoriesQueryKey() }); setEditing(null); setDraft({ slug: '', name: '', description: '', imageUrl: '', active: true, sortOrder: 0 }); };
    if (editing) update.mutate({ categoryId: editing, data: { name: draft.name, description: draft.description, imageUrl: draft.imageUrl, active: draft.active, sortOrder: Number(draft.sortOrder) } }, { onSuccess });
    else create.mutate({ data: { ...draft, sortOrder: Number(draft.sortOrder) } }, { onSuccess });
  };
  return <AdminShell title="Categories" eyebrow="Catalog structure"><div className="admin-settings-grid"><section className="admin-table-card"><div className="admin-table-heading"><div><span className="eyebrow">Current categories</span><h2>Manage customer shelves</h2></div></div>{list.isLoading ? <Loading /> : list.isError ? <AdminForbidden error={list.error} retry={() => list.refetch()} /> : list.data?.length ? <div className="table-scroll"><table><thead><tr><th>Name</th><th>Slug</th><th>Visibility</th><th>Order</th><th></th></tr></thead><tbody>{list.data.map((category) => <tr key={category.id}><td><b>{category.name}</b><small>{category.description}</small></td><td>{category.slug}</td><td>{category.active ? 'Active' : 'Hidden'}</td><td>{category.sortOrder}</td><td><button className="table-action" onClick={() => { setEditing(category.id); setDraft({ slug: category.slug, name: category.name, description: category.description, imageUrl: category.imageUrl, active: category.active, sortOrder: category.sortOrder }); }}>Edit</button><button className="table-action" onClick={() => { if (window.confirm(`Delete ${category.name}?`)) remove.mutate({ categoryId: category.id }, { onSuccess: () => qc.invalidateQueries({ queryKey: getListAdminCategoriesQueryKey() }) }); }}>Delete</button></td></tr>)}</tbody></table></div> : <div className="empty-panel"><h3>No categories yet</h3><p>Add a category when you are ready to organize real products.</p></div>}</section><section className="admin-table-card"><div className="admin-table-heading"><div><span className="eyebrow">{editing ? 'Edit category' : 'New category'}</span><h2>{editing ? 'Update details' : 'Create a shelf'}</h2></div></div><form className="settings-form" onSubmit={save}><Field label="Category name"><input required minLength={2} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field><Field label="Slug"><input required minLength={2} disabled={!!editing} value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} /></Field><Field label="Description"><textarea value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field><Field label="Image URL (optional)"><input value={draft.imageUrl} onChange={(e) => setDraft({ ...draft, imageUrl: e.target.value })} /></Field><Field label="Sort order"><input type="number" min="0" value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: Number(e.target.value) })} /></Field><label className="checkbox-field"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> Show category in storefront</label>{(create.isError || update.isError || remove.isError) && <Notice kind="error">{errorText(create.error || update.error || remove.error)}</Notice>}<button className="button button-dark" disabled={create.isPending || update.isPending}>{editing ? 'Save category' : 'Create category'}</button>{editing && <button type="button" className="text-link" onClick={() => { setEditing(null); setDraft({ slug: '', name: '', description: '', imageUrl: '', active: true, sortOrder: 0 }); }}>Discard edit</button>}</form></section></div></AdminShell>;
}
function AdminCustomers() {
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const customers = useListAdminCustomers(term ? { q: term } : {});
  return <AdminShell title="Customers" eyebrow="Customer relationships"><section className="admin-table-card"><div className="admin-table-heading"><div><span className="eyebrow">Order history only</span><h2>Customers with a recorded order</h2></div></div><form className="admin-filter" onSubmit={(e) => { e.preventDefault(); setTerm(search.trim()); }}><input aria-label="Search customers" placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="input-customer-search" /><button className="button button-dark button-small">Search</button></form>{customers.isLoading ? <Loading label="Loading customers" /> : customers.isError ? <AdminForbidden error={customers.error} retry={() => customers.refetch()} /> : customers.data?.length ? <div className="table-scroll"><table><thead><tr><th>Customer</th><th>Orders</th><th>Paid total</th><th>Last order</th></tr></thead><tbody>{customers.data.map((customer, index) => <tr key={`${customer.email}-${index}`} data-testid={`row-customer-${index}`}><td><b>{customer.customerName}</b><small>{customer.email}</small></td><td>{customer.orderCount}</td><td>{formatMoney(customer.totalSpentMinor, customer.currency)}</td><td>{customer.lastOrderAt ? new Date(customer.lastOrderAt).toLocaleDateString() : '—'}</td></tr>)}</tbody></table></div> : <div className="empty-panel"><h3>No customer records</h3><p>Customers appear after placing a real order.</p></div>}</section></AdminShell>;
}
function AdminReviews() {
  const list = useListAdminReviews();
  const update = useUpdateAdminReview();
  const qc = useQueryClient();
  return <AdminShell title="Reviews" eyebrow="Customer feedback"><section className="admin-table-card"><div className="admin-table-heading"><div><span className="eyebrow">Moderation queue</span><h2>Reviews submitted by customers</h2></div></div>{list.isLoading ? <Loading label="Loading submitted reviews" /> : list.isError ? <AdminForbidden error={list.error} retry={() => list.refetch()} /> : list.data?.length ? <div className="admin-review-list">{list.data.map((review) => <article className="admin-review" key={review.id}><div><span className="eyebrow">{review.productName} · {review.customerName} · {review.rating}/5</span><h3>{review.title}</h3><p>{review.body}</p><small>{review.email} · {new Date(review.createdAt).toLocaleDateString()}</small></div><Field label="Store reply"><textarea defaultValue={review.storeReply || ''} rows={3} aria-label={`Reply to review ${review.id}`} data-testid={`input-review-reply-${review.id}`} /></Field><div className="admin-review-actions"><span className={`status-tag ${review.status}`}>{human(review.status)}</span>{(['approved', 'rejected'] as const).map((status) => <button key={status} className="table-action" disabled={update.isPending} onClick={(event) => { const card = (event.currentTarget.closest('.admin-review') as HTMLElement); const response = card.querySelector('textarea')?.value || ''; update.mutate({ reviewId: review.id, data: { status, storeReply: response || null } }, { onSuccess: () => qc.invalidateQueries({ queryKey: getListAdminReviewsQueryKey() }) }); }} data-testid={`button-review-${status}-${review.id}`}>{status === 'approved' ? 'Approve' : 'Reject'}</button>)}</div></article>)}</div> : <div className="empty-panel"><h3>No reviews to moderate</h3><p>Real customer submissions will be listed here.</p></div>}{update.isError && <Notice kind="error">{errorText(update.error)}</Notice>}</section></AdminShell>;
}
function AdminOrderTable({ rows }: { rows: AdminOrder[] }) {
  return rows.length ? <div className="table-scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>Payment</th><th>Total</th><th>Status</th><th>Placed</th></tr></thead><tbody>{rows.map((order) => <tr key={order.id} data-testid={`row-overview-order-${order.id}`}><td><b>{order.orderNumber}</b></td><td>{order.customerName}<small>{order.email}</small></td><td><span className={`status-tag ${order.paymentStatus}`}>{human(order.paymentStatus)}</span></td><td>{formatMoney(order.totalMinor, order.currency)}</td><td><span className="status-pill">{human(order.status)}</span></td><td>{new Date(order.createdAt).toLocaleDateString('en-NG', { dateStyle: 'medium' })}</td></tr>)}</tbody></table></div> : <div className="empty-panel">No recent orders to show.</div>;
}
const blankProduct = {
  name: '', slug: '', brand: '', categorySlug: '', description: '', priceMinor: 0, compareAtMinor: null as number | null,
  imageUrl: '', images: [] as string[], published: false, condition: 'new' as 'new' | 'refurbished' | 'open_box', stock: 0, featured: false, specifications: [] as Specification[],
};
function AdminProducts() {
  const products = useListAdminProducts();
  const cats = useListCategories();
  const create = useCreateAdminProduct();
  const update = useUpdateAdminProduct();
  const remove = useDeleteAdminProduct();
  const requestUpload = useRequestAdminUploadUrl();
  const publishUpload = usePublishAdminUpload();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(blankProduct);
  const [specText, setSpecText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const openCreate = () => { setEditing(null); setCreating(true); setForm(blankProduct); setSpecText(''); setImages([]); setUploadError(''); };
  const openEdit = (product: Product) => { const gallery = [...new Set([product.imageUrl, ...(product.images || [])].filter(Boolean))]; setEditing(product); setCreating(true); setImages(gallery); setUploadError(''); setForm({ name: product.name, slug: product.slug, brand: product.brand, categorySlug: product.categorySlug, description: product.description, priceMinor: product.priceMinor, compareAtMinor: product.compareAtMinor, imageUrl: gallery[0] || '', images: gallery, published: product.published, condition: product.condition as typeof blankProduct.condition, stock: product.stock, featured: product.featured, specifications: product.specifications || [] }); setSpecText((product.specifications || []).map((s) => `${s.label}: ${s.value}`).join('\n')); };
  const close = () => { setCreating(false); setEditing(null); };
  const uploadImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploadError('');
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
    const selected = Array.from(files);
    for (const file of selected) {
      if (!allowed.includes(file.type) || file.size > 10 * 1024 * 1024) { setUploadError(`${file.name}: use JPEG, PNG, WebP or AVIF up to 10 MB.`); return; }
    }
    setUploading(true);
    try {
      for (const [index, file] of selected.entries()) {
        setUploadProgress(`Uploading ${index + 1} of ${selected.length}: ${file.name}`);
        const upload = await requestUpload.mutateAsync({ data: { name: file.name, size: file.size, contentType: file.type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif' } });
        const put = await fetch(upload.uploadURL, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
        if (!put.ok) throw new Error(`The file transfer failed for ${file.name}.`);
        const published = await publishUpload.mutateAsync({ data: { objectPath: upload.objectPath } });
        setImages((current) => [...current, published.imageUrl]);
      }
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'The image could not be uploaded. Try again.');
    } finally { setUploading(false); setUploadProgress(''); }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const specifications = specText.split('\n').map((line) => line.split(':')).filter((parts) => parts.length > 1 && parts[0].trim()).map((parts) => ({ label: parts[0].trim(), value: parts.slice(1).join(':').trim() }));
    if (editing) {
      const data: AdminProductUpdate = { name: form.name, description: form.description, priceMinor: Number(form.priceMinor), compareAtMinor: form.compareAtMinor === null ? null : Number(form.compareAtMinor), imageUrl: images[0] || '', images, published: form.published, condition: form.condition, stock: Number(form.stock), featured: form.featured, specifications };
      update.mutate({ productId: editing.id, data }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListAdminProductsQueryKey() }); qc.invalidateQueries({ queryKey: getListProductsQueryKey() }); qc.invalidateQueries({ queryKey: getGetProductQueryKey(editing.slug) }); close(); } });
    } else {
      const data: AdminProductInput = { ...form, images, imageUrl: images[0] || '', priceMinor: Number(form.priceMinor), stock: Number(form.stock), compareAtMinor: form.compareAtMinor === null ? null : Number(form.compareAtMinor), specifications };
      create.mutate({ data }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListAdminProductsQueryKey() }); qc.invalidateQueries({ queryKey: getListProductsQueryKey() }); close(); } });
    }
  };
  const busy = create.isPending || update.isPending || uploading;
  return <AdminShell title="Products" eyebrow="Catalog management"><section className="admin-table-card"><div className="admin-table-heading"><div><span className="eyebrow">Catalog</span><h2>Products and publication status</h2></div><button className="button button-dark" onClick={openCreate} data-testid="button-create-product"><Plus size={16} /> Add product</button></div>{products.isLoading ? <Loading label="Loading catalog" /> : products.isError ? <AdminForbidden error={products.error} retry={() => products.refetch()} /> : products.data?.length ? <div className="table-scroll"><table><thead><tr><th>Product</th><th>Category</th><th>Condition</th><th>Price</th><th>Stock</th><th>Visibility</th><th></th></tr></thead><tbody>{products.data.map((p) => <tr key={p.id} data-testid={`row-admin-product-${p.id}`}><td><span className="admin-product-name">{p.imageUrl && <Image src={p.imageUrl} alt={p.name} className="admin-product-thumb" />}<span><b>{p.name}</b><small>{p.brand} · {p.slug}</small></span></span></td><td>{p.category}</td><td>{human(p.condition)}</td><td>{formatMoney(p.priceMinor)}</td><td><span className={p.stock < 5 ? 'stock-out' : 'stock-ok'}>{p.stock}</span></td><td><span className={`status-tag ${p.published ? 'paid' : 'pending'}`}>{p.published ? 'Published' : 'Draft'}</span></td><td><button className="table-action" onClick={() => openEdit(p)} data-testid={`button-edit-product-${p.id}`}>Edit</button><button className="table-action" onClick={() => { if (window.confirm(`Delete ${p.name}?`)) remove.mutate({ productId: p.id }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListAdminProductsQueryKey() }); qc.invalidateQueries({ queryKey: getListProductsQueryKey() }); } }); }} data-testid={`button-delete-product-${p.id}`}>Delete</button></td></tr>)}</tbody></table></div> : <div className="empty-panel"><Box size={26} /><h3>No catalog items yet</h3><p>Add verified product details and images before publishing.</p></div>}</section>{creating && <div className="modal-backdrop" role="presentation"><section className="product-modal" role="dialog" aria-modal="true" aria-labelledby="product-form-title"><div className="modal-heading"><div><span className="eyebrow">{editing ? 'Update catalog' : 'New catalog item'}</span><h2 id="product-form-title">{editing ? 'Edit product' : 'Add a product'}</h2></div><button className="icon-button" onClick={close} aria-label="Close form" data-testid="button-close-product-form"><X /></button></div><form onSubmit={save}><div className="form-two"><Field label="Product name"><input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-product-name" /></Field><Field label="Slug"><input required minLength={2} disabled={!!editing} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} data-testid="input-product-slug" /></Field></div><div className="form-two"><Field label="Brand"><input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} data-testid="input-product-brand" /></Field><Field label="Category"><select required value={form.categorySlug} onChange={(e) => setForm({ ...form, categorySlug: e.target.value })} data-testid="select-product-category"><option value="">Choose category</option>{cats.data?.map((cat) => <option key={cat.id} value={cat.slug}>{cat.name}</option>)}</select></Field></div><Field label="Description"><textarea required rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} data-testid="input-product-description" /></Field><div className="upload-panel"><div><b>Product images</b><p>JPEG, PNG, WebP or AVIF · up to 10 MB each</p></div><label className="button button-light upload-button">Choose images<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple disabled={uploading} onChange={(e) => { void uploadImages(e.target.files); e.currentTarget.value = ''; }} data-testid="input-product-images" /></label>{uploading && <Notice kind="info">{uploadProgress}</Notice>}{uploadError && <Notice kind="error">{uploadError}</Notice>}{images.length > 0 && <div className="upload-gallery">{images.map((image, index) => <div className={`upload-image ${index === 0 ? 'primary' : ''}`} key={`${image}-${index}`}><Image src={image} alt={`Product gallery image ${index + 1}`} /><div>{index === 0 ? <span className="status-tag paid">Primary</span> : <button type="button" className="table-action" onClick={() => setImages((current) => [current[index], ...current.filter((_, i) => i !== index)])}>Make primary</button>}<button type="button" className="table-action" onClick={() => setImages((current) => current.filter((_, i) => i !== index))} aria-label={`Remove image ${index + 1}`}>Remove</button>{index > 0 && <button type="button" className="table-action" onClick={() => setImages((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })} aria-label={`Move image ${index + 1} earlier`}>Move earlier</button>}</div></div>)}</div>}</div><div className="form-three"><Field label={`Price (${window.localStorage.getItem('gadget-store-currency') || 'USD'})`}><input type="number" min="0" step="0.01" required value={form.priceMinor / 100 || ''} onChange={(e) => setForm({ ...form, priceMinor: Math.round(Number(e.target.value) * 100) })} data-testid="input-product-price" /></Field><Field label="Compare-at price"><input type="number" min="0" step="0.01" value={form.compareAtMinor === null ? '' : form.compareAtMinor / 100} onChange={(e) => setForm({ ...form, compareAtMinor: e.target.value ? Math.round(Number(e.target.value) * 100) : null })} data-testid="input-product-compare-price" /></Field><Field label="Stock"><input type="number" min="0" step="1" required value={form.stock} onChange={(e) => setForm({ ...form, stock: Number(e.target.value) })} data-testid="input-product-stock" /></Field></div><div className="form-two"><Field label="Condition"><select value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value as typeof blankProduct.condition })} data-testid="select-product-condition"><option value="new">New</option><option value="refurbished">Refurbished</option><option value="open_box">Open box</option></select></Field><div className="product-checks"><label className="checkbox-field"><input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} data-testid="input-product-featured" /> Feature on storefront</label><label className="checkbox-field"><input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} data-testid="input-product-published" /> Publish product</label></div></div><Field label="Specifications (one per line: Label: Value)"><textarea rows={3} value={specText} onChange={(e) => setSpecText(e.target.value)} placeholder={'Storage: 256GB\\nDisplay: 6.1 inch'} data-testid="input-product-specifications" /></Field>{form.published && images.length === 0 && <Notice kind="error">Add at least one verified image before publishing this item.</Notice>}{(create.isError || update.isError) && (isForbidden(create.error || update.error) ? <AdminForbidden error={create.error || update.error} retry={() => products.refetch()} /> : <Notice kind="error">{errorText(create.error || update.error)}</Notice>)}{remove.isError && <Notice kind="error">{errorText(remove.error)}</Notice>}<div className="modal-actions"><button type="button" className="button button-light" onClick={close} data-testid="button-cancel-product">Cancel</button><button className="button button-dark" disabled={busy || (form.published && images.length === 0)} data-testid="button-save-product">{busy ? 'Saving…' : editing ? 'Save changes' : 'Create product'}</button></div></form></section></div>}</AdminShell>;
}
function SignInPage() {
  if (!authEnabled) return <AuthUnavailable />;
  return <div className="auth-layout"><div className="auth-brand-panel"><Link href="/" className="brand-lockup"><span className="brand-mark">G</span><span><b>Gadget Store</b><small>GOOD TECH. NO GUESSWORK.</small></span></Link><div><span className="eyebrow">For the people behind the store</span><h1>Run the shop.<br /><em>Keep it honest.</em></h1><p>Sign in with your authorised team account to manage orders and the product catalog.</p></div><Link href="/" className="text-link">Back to the storefront <ArrowLeft size={14} /></Link></div><main className="auth-card-wrap"><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /></main></div>;
}
function SignUpPage() {
  if (!authEnabled) return <AuthUnavailable />;
  return <div className="auth-layout"><div className="auth-brand-panel"><Link href="/" className="brand-lockup"><span className="brand-mark">G</span><span><b>Gadget Store</b><small>GOOD TECH. NO GUESSWORK.</small></span></Link><div><span className="eyebrow">A store worth trusting</span><h1>Good tech.<br /><em>Good people.</em></h1><p>Create your account to stay connected to the team and your orders.</p></div><Link href="/" className="text-link">Back to the storefront <ArrowLeft size={14} /></Link></div><main className="auth-card-wrap"><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></main></div>;
}
function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const queryClient = useQueryClient();
  const previousUserId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (previousUserId.current !== undefined && previousUserId.current !== userId) queryClient.clear();
      previousUserId.current = userId;
    });
    return unsubscribe;
  }, [addListener, queryClient]);
  return null;
}
function PrivacyPolicyPage() {
  return <div className="legal-page">
    <div className="legal-shell">
      <header className="legal-header"><Link href="/" className="history-back-button"><ArrowLeft size={16} /> Back to store</Link></header>
      <main className="legal-content">
        <span className="eyebrow">Privacy</span>
        <h1>Privacy Policy</h1>
        <p className="legal-updated">Last updated November 11, 2026</p>
        <div className="legal-disclaimer" role="note"><b>General template — not legal advice.</b> This jurisdiction-neutral draft should be reviewed and adapted to the store’s actual practices and applicable laws before it is relied on.</div>
        <section><h2>Information handled by the site</h2><p>When you place an order or contact support, you may provide your name, email address, phone number, delivery details, order information, and the messages you send. If you submit a product review, the review content and the name you provide are also handled.</p><p>The site uses essential browser storage to keep your cart, saved items, and sign-in state working. Your browser may also send basic technical information needed to deliver and protect the site.</p></section>
        <section><h2>How information is used</h2><p>Information is used to manage orders and delivery, respond to support requests, show saved items and order status, protect the site from misuse, and meet applicable legal obligations.</p></section>
        <section><h2>Payments and service providers</h2><p>If online checkout is enabled, payment is completed through the payment provider’s hosted checkout. Do not send card numbers or security codes in support messages. The site may rely on service providers for hosting, sign-in, transactional email, and payment processing; each provider should handle information only as needed to provide its service.</p></section>
        <section><h2>Sharing and retention</h2><p>Information may be shared with service providers that help operate the site, or when disclosure is required to address legal obligations or protect people and the service. Information should be kept only as long as needed for the purposes described here or as required by applicable law.</p></section>
        <section><h2>Security</h2><p>Reasonable safeguards should be used to protect information. No website or electronic storage method can be guaranteed completely secure, so please avoid sending sensitive payment details through messages or support forms.</p></section>
        <section><h2>Your choices</h2><p>You may ask to access, correct, or delete information you submitted, subject to legal and operational requirements. Use the customer support page to make a request. You can also clear browser storage to remove locally saved cart and wishlist state.</p></section>
        <section><h2>Children</h2><p>This store is not designed to collect personal information from children. A parent or guardian who believes a child has submitted personal information can contact support and request assistance.</p></section>
        <section><h2>Changes to this page</h2><p>This policy may be updated when site practices change. The latest revision date will be shown at the top of this page.</p></section>
        <p className="legal-contact">For a privacy request, use the <Link href="/support">customer support page</Link>.</p>
      </main>
      <footer className="legal-footer"><Link href="/">Storefront</Link><Link href="/support">Customer support</Link></footer>
    </div>
  </div>;
}
function NotFound() {
  return <StoreShell><div className="not-found"><span className="eyebrow">404 · Wrong shelf</span><h1>That page isn’t here.</h1><p>Let’s take you back to the store.</p><Link href="/" className="button button-dark">Back to the storefront <ArrowRight size={15} /></Link></div></StoreShell>;
}
function ProtectedAdminPage({ children }: { children: ReactNode }) {
  return <AdminGuard>{children}</AdminGuard>;
}
function Router() {
  return <Switch>
    <Route path="/" component={HomePage} />
    <Route path="/category/:slug" component={CatalogPage} />
    <Route path="/product/:slug" component={ProductPage} />
    <Route path="/cart" component={CartPage} />
    <Route path="/wishlist" component={WishlistPage} />
    <Route path="/checkout" component={CheckoutPage} />
    <Route path="/order/:orderNumber" component={PrivateOrderPage} />
    <Route path="/support" component={SupportPage} />
    <Route path="/support/:ticketId" component={SupportTicketPage} />
    <Route path="/privacy-policy" component={PrivacyPolicyPage} />
    <Route path="/admin" component={() => <ProtectedAdminPage><AdminHome /></ProtectedAdminPage>} />
    <Route path="/admin/orders" component={() => <ProtectedAdminPage><AdminOrders /></ProtectedAdminPage>} />
    <Route path="/admin/support" component={() => <ProtectedAdminPage><AdminSupport /></ProtectedAdminPage>} />
    <Route path="/admin/products" component={() => <ProtectedAdminPage><AdminProducts /></ProtectedAdminPage>} />
    <Route path="/admin/categories" component={() => <ProtectedAdminPage><AdminCategories /></ProtectedAdminPage>} />
    <Route path="/admin/customers" component={() => <ProtectedAdminPage><AdminCustomers /></ProtectedAdminPage>} />
    <Route path="/admin/reviews" component={() => <ProtectedAdminPage><AdminReviews /></ProtectedAdminPage>} />
    <Route path="/admin/settings" component={() => <ProtectedAdminPage><AdminSettingsPage /></ProtectedAdminPage>} />
    <Route path="/sign-in/*?" component={SignInPage} />
    <Route path="/sign-up/*?" component={SignUpPage} />
    <Route component={NotFound} />
  </Switch>;
}
function RoutedApp() {
  const [, setLocation] = useLocation();
  return <ClerkProvider
    publishableKey={clerkPubKey as string}
    proxyUrl={clerkProxyUrl}
    appearance={clerkAppearance}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
    localization={{ signIn: { start: { title: 'Welcome back', subtitle: 'Sign in to the Gadget Store team' } }, signUp: { start: { title: 'Create your account', subtitle: 'Join Gadget Store' } } }}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
  >
    <QueryClientProvider client={queryClient}><ClerkQueryClientCacheInvalidator /><Router /></QueryClientProvider>
  </ClerkProvider>;
}
function App() {
  return <WouterRouter base={basePath}>
    {authEnabled ? <RoutedApp /> : <QueryClientProvider client={queryClient}><Router /></QueryClientProvider>}
  </WouterRouter>;
}
export default App;
