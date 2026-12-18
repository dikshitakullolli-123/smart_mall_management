import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  History,
  LogOut,
  Minus,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  ScanBarcode,
  Search,
  ShoppingBag,
  ShoppingCart,
  Ticket,
  Trash2,
  User,
} from 'lucide-react';
import { api, getAuthToken } from '../services/api.ts';
import { connectMallRealtime } from '../services/realtime.ts';
import { formatCurrency } from '../shared/cartLogic.ts';
import type { AuthUser, BillRecord, CounterLiveBoardEntry, Product, ShoppingSession, Trolley } from '../shared/types.ts';
import { BillReceiptModal } from './BillReceiptModal.tsx';
import { CameraScannerModal } from './CameraScannerModal.tsx';
import { LiveCounterTokenBoard } from './LiveCounterTokenBoard.tsx';
import { PreferencesControls, usePreferences } from './PreferencesContext.tsx';
import { ProductVisual } from './ProductVisual.tsx';
import { QrCodeGraphic } from './QrCodeGraphic.tsx';

interface CustomerDashboardProps {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
}

type CustomerTab = 'shop' | 'cart' | 'trolley' | 'history' | 'profile';

export const CustomerDashboard: React.FC<CustomerDashboardProps> = ({
  user,
  onUserUpdated,
  onLogout,
}) => {
  const { t, tStatus, tCategory } = usePreferences();

  const [activeTab, setActiveTab] = useState<CustomerTab>('shop');
  const [products, setProducts] = useState<Product[]>([]);
  const [trolleys, setTrolleys] = useState<Trolley[]>([]);
  const [session, setSession] = useState<ShoppingSession | null>(null);
  const [counterBoard, setCounterBoard] = useState<CounterLiveBoardEntry[]>([]);
  const [history, setHistory] = useState<BillRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [scannerMode, setScannerMode] = useState<'barcode' | 'trolley' | null>(null);
  const [lastScanned, setLastScanned] = useState<Product | null>(null);
  const [quickBarcode, setQuickBarcode] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [confirmRemoveTrolley, setConfirmRemoveTrolley] = useState(false);
  const [removingTrolley, setRemovingTrolley] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<BillRecord | null>(null);

  // Profile form state
  const [profileName, setProfileName] = useState(user.name);
  const [profileEmail, setProfileEmail] = useState(user.email);
  const [profileMobile, setProfileMobile] = useState(user.mobile);
  const [savingProfile, setSavingProfile] = useState(false);

  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [prodRes, trolRes, sesRes, histRes] = await Promise.all([
        api.shared.listProducts(),
        api.shared.listTrolleys(),
        api.customer.getSession(),
        api.customer.getHistory(),
      ]);
      setProducts(prodRes.products);
      setTrolleys(trolRes.trolleys);
      setSession(sesRes.session);
      setCounterBoard(sesRes.counterBoard ?? []);
      setHistory(histRes.history);
    } catch (err) {
      if (!quiet) {
        setError(err instanceof Error ? err.message : 'Unable to load store data.');
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
    const token = getAuthToken();
    if (!token) return;
    return connectMallRealtime(token, {
      onEvent: (event) => {
        if (event.type === 'sync:cart' || event.type === 'sync:counter') {
          setSession(event.payload.session);
          setCounterBoard(event.payload.counterBoard);
          if (
            event.type === 'sync:cart' &&
            (event.payload.action === 'trolley_connected' || event.payload.action === 'trolley_removed')
          ) {
            void api.shared
              .listTrolleys()
              .then((r) => setTrolleys(r.trolleys))
              .catch(() => {});
          }
          if (event.type === 'sync:counter' && event.payload.action === 'checkout_completed') {
            setLastScanned(null);
            void loadData(true);
          }
        } else if (event.type === 'sync:catalog') {
          void loadData(true);
        }
      },
      onReconnect: () => {
        void loadData(true);
      },
    });
  }, [loadData]);

  useEffect(() => {
    setProfileName(user.name);
    setProfileEmail(user.email);
    setProfileMobile(user.mobile);
  }, [user]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.map((p) => p.category)));
    return ['All', ...cats];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat = selectedCategory === 'All' || p.category === selectedCategory;
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.productCode.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [products, searchQuery, selectedCategory]);

  const handleConnectTrolley = async (code: string) => {
    setError(null);
    setNotice(null);
    setConfirmRemoveTrolley(false);
    const res = await api.customer.connectTrolley(code);
    setSession(res.session);
    setScannerMode(null);
    setNotice(`Connected to Trolley ${res.session.trolleyNumber}. Ready to scan barcodes.`);
    await loadData(true);
  };

  const handleDisconnectTrolley = async () => {
    setError(null);
    setNotice(null);
    setRemovingTrolley(true);
    try {
      const res = await api.customer.disconnectTrolley();
      const releasedLabel = res.releasedTrolleyNumber ?? session?.trolleyNumber ?? 'Trolley';
      setSession(null);
      setLastScanned(null);
      setConfirmRemoveTrolley(false);
      setNotice(`Removed ${releasedLabel}. You can scan or select a new trolley anytime.`);
      await loadData(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot remove trolley.');
    } finally {
      setRemovingTrolley(false);
    }
  };

  const requestRemoveTrolley = () => {
    if (!session) return;
    if (session.items.length > 0) {
      setConfirmRemoveTrolley(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    void handleDisconnectTrolley();
  };

  const handleScanBarcode = async (barcode: string) => {
    setError(null);
    setNotice(null);
    const res = await api.customer.scanBarcode(barcode);
    setLastScanned(res.scannedProduct);
    setSession(res.session);
    setScannerMode(null);
    setQuickBarcode('');
    setNotice(`Scanned ${res.scannedProduct.name} (${formatCurrency(res.scannedProduct.price)}).`);
  };

  const handleQuickBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickBarcode.trim()) return;
    try {
      await handleScanBarcode(quickBarcode.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode scan failed.');
    }
  };

  const handleUpdateQty = async (productId: number, quantity: number) => {
    setError(null);
    try {
      const res = await api.customer.updateCartQuantity(productId, quantity);
      setSession(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update quantity.');
    }
  };

  const handleRemoveItem = async (productId: number) => {
    setError(null);
    try {
      const res = await api.customer.removeCartItem(productId);
      setSession(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove item.');
    }
  };

  const handleReadyForBilling = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.customer.markReadyForBilling();
      setSession(res.session);
      if (res.counterBoard) {
        setCounterBoard(res.counterBoard);
      }
      setNotice(
        t('tokenAssignedNotice', {
          token: res.session.tokenNumber ?? '',
          counter: res.session.assignedCounter ?? 'Counter 01',
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark ready for billing.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingProfile(true);
    try {
      const res = await api.customer.updateProfile({
        name: profileName,
        email: profileEmail,
        mobile: profileMobile,
      });
      onUserUpdated(res.user);
      setNotice('Profile details updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const cartCount = session?.totals.itemCount ?? 0;
  const itemLabel =
    cartCount === 1 ? t('itemCountSingle') : t('itemCountPlural', { count: cartCount });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#07111E] text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200">
      {/* 3-Zone Top Bar */}
      <header className="bg-[#0B192C] text-white sticky top-0 z-30 border-b border-slate-800 shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 text-base sm:text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0">
            <img
              src="/assets/aistudio/file_00000000449c82119cebf32a736fd622_eb1080c8.png"
              alt="SMART MALL icon"
              className="w-8 h-8 rounded-md object-contain bg-white p-0.5 shrink-0"
            />
            <span className="hidden xs:inline sm:inline">SMART MALL</span>
          </span>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300">
            {[
              { id: 'shop', label: t('navShopScan') },
              { id: 'cart', label: t('navCart', { count: cartCount }) },
              { id: 'trolley', label: t('navTrolleyQr') },
              { id: 'history', label: t('navHistory') },
              { id: 'profile', label: t('navProfile') },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id as CustomerTab)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === item.id
                    ? 'text-white border-blue-400 font-semibold'
                    : 'border-transparent hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PreferencesControls variant="navy" compact />
            <button
              type="button"
              onClick={onLogout}
              aria-label={t('logout')}
              title={t('logout')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('logout')}</span>
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Tab Bar */}
        <div className="lg:hidden flex items-center justify-around border-t border-slate-800 bg-[#0B192C] px-2 py-1.5">
          {[
            { id: 'shop', label: t('navScanShort'), icon: ScanBarcode },
            { id: 'cart', label: t('navCart', { count: cartCount }), icon: ShoppingCart },
            { id: 'trolley', label: t('navTrolleyShort'), icon: QrCode },
            { id: 'history', label: t('navHistory'), icon: History },
            { id: 'profile', label: t('navProfile'), icon: User },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id as CustomerTab)}
                className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded text-[11px] font-medium ${
                  activeTab === item.id ? 'text-blue-300' : 'text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Trolley Connection & Live Summary Banner */}
        <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {t('customerLabel')}: {user.name}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{user.userCode}</span>
              {session && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-blue-700 dark:text-sky-400">
                    {t('sessionPrefix')} {tStatus(session.status)}
                  </span>
                </>
              )}
            </div>

            {session ? (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-3">
                  <h1 className="text-xl font-bold text-[#0B192C] dark:text-white">
                    {t('connectedTrolleyLabel')}{' '}
                    <span className="font-mono text-blue-700 dark:text-sky-400">{session.trolleyNumber}</span>
                  </h1>
                  <span className="text-sm text-slate-600 dark:text-slate-300 tabular-nums">
                    {itemLabel} · {t('estBillLabel')} {formatCurrency(session.totals.estimatedTotal)}
                  </span>
                </div>
                {session.tokenNumber && (
                  <div className="inline-flex flex-wrap items-center gap-2.5 text-xs font-semibold text-[#0B192C] dark:text-slate-100 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-lg px-3 py-1.5">
                    <Ticket className="w-3.5 h-3.5 text-blue-700 dark:text-sky-400 shrink-0" />
                    <span>{t('yourLiveTokenTitle')}:</span>
                    <span className="font-mono font-extrabold text-blue-700 dark:text-sky-300">
                      {session.tokenNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{session.assignedCounter ?? 'Counter 01'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {session.queuePosition === 0 || session.calledAt
                        ? t('nowServingLabel')
                        : session.queuePosition
                          ? t('queuePositionLabel', { pos: session.queuePosition })
                          : tStatus(session.status)}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <h1 className="text-xl font-bold text-[#0B192C] dark:text-white">{t('noTrolleyConnected')}</h1>
                <p className="text-sm text-slate-600 dark:text-slate-300">{t('noTrolleyDesc')}</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {!session ? (
              <>
                <button
                  type="button"
                  onClick={() => setScannerMode('trolley')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl transition-colors whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  {t('scanTrolleyQr')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('trolley')}
                  className="px-4 py-2.5 text-sm font-semibold text-[#0B192C] dark:text-slate-100 bg-slate-100 hover:bg-slate-200 dark:bg-[#16263D] dark:hover:bg-[#1E3352] border border-slate-200 dark:border-slate-700 rounded-xl transition-colors whitespace-nowrap"
                >
                  {t('browseTrolleys')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setScannerMode('barcode')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl transition-colors whitespace-nowrap"
                >
                  <ScanBarcode className="w-4 h-4" />
                  {t('scanProductBarcode')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('cart')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B192C] dark:text-slate-100 bg-slate-100 hover:bg-slate-200 dark:bg-[#16263D] dark:hover:bg-[#1E3352] border border-slate-200 dark:border-slate-700 rounded-xl transition-colors whitespace-nowrap"
                >
                  <ShoppingCart className="w-4 h-4" />
                  {t('viewCartCount', { count: cartCount })}
                </button>
                <button
                  type="button"
                  disabled={removingTrolley}
                  onClick={requestRemoveTrolley}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-xl transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  {t('removeTrolley')}
                </button>
              </>
            )}
          </div>
        </section>

        {confirmRemoveTrolley && session && (
          <div
            role="region"
            aria-label="Confirm trolley removal"
            className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="text-sm text-amber-950 dark:text-amber-100">
              <span className="font-bold">{t('confirmRemoveTitle', { trolley: session.trolleyNumber })}</span>{' '}
              {t('confirmRemoveDesc', { count: itemLabel })}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={removingTrolley}
                onClick={() => setConfirmRemoveTrolley(false)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#16263D] border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#1E3352] rounded-lg"
              >
                {t('keepTrolley')}
              </button>
              <button
                type="button"
                disabled={removingTrolley}
                onClick={() => void handleDisconnectTrolley()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {removingTrolley ? t('removing') : t('confirmRemoveBtn')}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 font-medium"
          >
            {error}
          </div>
        )}
        {notice && (
          <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-sm text-blue-900 dark:text-sky-200 font-medium flex items-center justify-between gap-4">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-semibold text-blue-700 dark:text-sky-300 hover:underline shrink-0"
            >
              {t('dismiss')}
            </button>
          </div>
        )}

        {/* TAB 1: SHOP & BARCODE SCANNER */}
        {activeTab === 'shop' && (
          <div className="space-y-6">
            <LiveCounterTokenBoard
              counters={counterBoard}
              highlightCounter={session?.assignedCounter}
              highlightTokenNumber={session?.tokenNumber}
            />

            {/* Barcode Scanner Quick Bar + Last Scanned Product */}
            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 min-w-0 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('barcodeScannerTitle')}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t('barcodeScannerDesc')}</p>
                  </div>
                  <button
                    type="button"
                    disabled={!session}
                    onClick={() => setScannerMode('barcode')}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <ScanBarcode className="w-4 h-4" />
                    {t('openCamera')}
                  </button>
                </div>

                <form onSubmit={handleQuickBarcodeSubmit} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={quickBarcode}
                    onChange={(e) => setQuickBarcode(e.target.value)}
                    disabled={!session}
                    placeholder={session ? t('barcodePlaceholderReady') : t('barcodePlaceholderLocked')}
                    aria-label="Enter product barcode"
                    className="w-full min-w-0 flex-1 px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white dark:focus:bg-[#162844] disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!session || !quickBarcode.trim()}
                    className="w-full sm:w-auto px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {t('addByBarcode')}
                  </button>
                </form>

                {!session && (
                  <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">{t('unlockBarcodeHint')}</p>
                )}
              </div>

              <div className="lg:col-span-5 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between min-w-0 shadow-xs">
                <h2 className="text-sm font-bold text-[#0B192C] dark:text-white mb-3">{t('lastScannedProduct')}</h2>
                {lastScanned ? (
                  <div className="flex items-center gap-4">
                    <div className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                      <ProductVisual imageUrl={lastScanned.imageUrl} name={lastScanned.name} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm font-bold text-[#0B192C] dark:text-white truncate">{lastScanned.name}</p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {lastScanned.barcode} · {t('stockLabel')} {lastScanned.stock}
                      </p>
                      <p className="text-base font-bold text-blue-700 dark:text-sky-400 tabular-nums">
                        {formatCurrency(lastScanned.price)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400 py-4">{t('lastScannedEmpty')}</p>
                )}
              </div>
            </div>

            {/* Live Mall Inventory Catalog */}
            <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5 min-w-0 shadow-xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('liveMallInventory')}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t('liveMallInventoryDesc')}</p>
                </div>

                <div className="flex items-center gap-2 w-full md:w-auto">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('searchProductsPlaceholder')}
                      aria-label="Search store products"
                      className="w-full pl-9 pr-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white dark:focus:bg-[#162844]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadData(true)}
                    aria-label="Refresh product prices"
                    className="p-2 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-[#16263D] shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-[#13233A] rounded-xl max-w-full border border-slate-200/70 dark:border-slate-800">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      selectedCategory === cat
                        ? 'bg-white dark:bg-blue-600 text-[#0B192C] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white'
                    }`}
                  >
                    {tCategory(cat)}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-72 rounded-2xl bg-slate-100 dark:bg-[#13233A] animate-pulse" />
                  ))}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  {t('noProductsMatch')}
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredProducts.map((product) => {
                    const inCart = session?.items.find((i) => i.productId === product.id);
                    const outOfStock = product.stock <= 0;
                    return (
                      <article
                        key={product.id}
                        className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-[#13233A] flex flex-col justify-between hover:border-blue-300 dark:hover:border-blue-500 shadow-xs hover:shadow-md transition-all"
                      >
                        <div>
                          <div className="aspect-[4/3] bg-slate-50 dark:bg-[#0B192C] border-b border-slate-100 dark:border-slate-800 overflow-hidden">
                            <ProductVisual imageUrl={product.imageUrl} name={product.name} />
                          </div>
                          <div className="p-4 space-y-2">
                            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                              <span>{tCategory(product.category)}</span>
                              <span className="font-mono">{product.barcode}</span>
                            </div>
                            <h3 className="text-base font-bold text-[#0B192C] dark:text-white leading-snug">
                              {product.name}
                            </h3>
                            <div className="flex items-baseline justify-between pt-1">
                              <span className="text-lg font-extrabold text-[#0B192C] dark:text-sky-300 tabular-nums">
                                {formatCurrency(product.price)}
                              </span>
                              <span
                                className={`text-xs font-semibold tabular-nums ${
                                  outOfStock
                                    ? 'text-red-600 dark:text-red-400'
                                    : product.stockStatus === 'low_stock'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {outOfStock ? t('outOfStock') : t('inStockCount', { count: product.stock })}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="px-4 pb-4">
                          {inCart ? (
                            <div className="flex items-center justify-between bg-slate-100 dark:bg-[#0B192C] rounded-xl p-1.5 border border-slate-200 dark:border-slate-700">
                              <button
                                type="button"
                                aria-label={`Decrease ${product.name}`}
                                onClick={() => void handleUpdateQty(product.id, inCart.quantity - 1)}
                                className="w-9 h-9 flex items-center justify-center rounded-lg bg-white dark:bg-[#16263D] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white hover:bg-slate-50 dark:hover:bg-[#1E3352]"
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                              <span className="text-sm font-bold text-[#0B192C] dark:text-white tabular-nums">
                                {t('inCartCount', { count: inCart.quantity })}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase ${product.name}`}
                                disabled={inCart.quantity >= product.stock}
                                onClick={() => void handleUpdateQty(product.id, inCart.quantity + 1)}
                                className="w-9 h-9 flex items-center justify-center rounded-lg bg-white dark:bg-[#16263D] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white hover:bg-slate-50 dark:hover:bg-[#1E3352] disabled:opacity-40"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={!session || outOfStock}
                              onClick={() =>
                                void handleScanBarcode(product.barcode).catch((err) =>
                                  setError(err instanceof Error ? err.message : 'Unable to scan product.'),
                                )
                              }
                              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-500 rounded-xl transition-colors"
                            >
                              <ScanBarcode className="w-4 h-4" />
                              {!session ? t('connectTrolleyFirstBtn') : outOfStock ? t('outOfStock') : t('scanAndAdd')}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: SHOPPING CART */}
        {activeTab === 'cart' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xs">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('yourShoppingCart')}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {session ? t('cartTrolleyBanner', { trolley: session.trolleyNumber }) : t('noTrolleyShort')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!session}
                  onClick={() => setScannerMode('barcode')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-40 rounded-lg whitespace-nowrap"
                >
                  <ScanBarcode className="w-4 h-4" />
                  {t('scanProductBarcode')}
                </button>
              </div>

              {!session || session.items.length === 0 ? (
                <div className="py-14 text-center space-y-3">
                  <ShoppingBag className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{t('emptyCartMsg')}</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab(session ? 'shop' : 'trolley')}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] dark:bg-blue-600 rounded-lg"
                  >
                    {session ? t('scanProductsBtn') : t('connectATrolleyBtn')}
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {session.items.map((item) => (
                    <div
                      key={item.productId}
                      className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                          <ProductVisual imageUrl={item.imageUrl} name={item.productName} />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <h3 className="text-sm font-bold text-[#0B192C] dark:text-white truncate">
                            {item.productName}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                            {item.barcode} · {formatCurrency(item.unitPrice)} {t('eachLabel')}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-[#13233A] rounded-lg p-1 border border-slate-200 dark:border-slate-700">
                          <button
                            type="button"
                            aria-label={`Decrease quantity of ${item.productName}`}
                            onClick={() => void handleUpdateQty(item.productId, item.quantity - 1)}
                            className="w-8 h-8 flex items-center justify-center rounded bg-white dark:bg-[#16263D] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#1E3352]"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-8 text-center text-sm font-bold tabular-nums">{item.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${item.productName}`}
                            disabled={item.quantity >= item.availableStock}
                            onClick={() => void handleUpdateQty(item.productId, item.quantity + 1)}
                            className="w-8 h-8 flex items-center justify-center rounded bg-white dark:bg-[#16263D] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#1E3352] disabled:opacity-40"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <span className="w-24 text-right text-sm font-bold text-[#0B192C] dark:text-white tabular-nums">
                          {formatCurrency(item.lineTotal)}
                        </span>

                        <button
                          type="button"
                          aria-label={`Remove ${item.productName}`}
                          onClick={() => void handleRemoveItem(item.productId)}
                          className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Summary & Checkout Pass */}
            <div className="lg:col-span-4 space-y-6">
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('estimatedBill')}</h2>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>{t('productsUnique', { count: session?.totals.uniqueCount ?? 0 })}</span>
                    <span className="tabular-nums font-medium">
                      {t('unitsCount', { count: session?.totals.itemCount ?? 0 })}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>{t('subtotal')}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(session?.totals.subtotal ?? 0)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>{t('mallTax')}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(session?.totals.taxAmount ?? 0)}</span>
                  </div>
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between text-base font-extrabold text-[#0B192C] dark:text-white">
                    <span>{t('estimatedTotal')}</span>
                    <span className="tabular-nums text-blue-700 dark:text-sky-400">
                      {formatCurrency(session?.totals.estimatedTotal ?? 0)}
                    </span>
                  </div>
                </div>

                {session && session.items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleReadyForBilling()}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {session.status === 'ready_for_billing' ? t('sentToCounter') : t('completeShoppingBtn')}
                  </button>
                )}

                {session && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col items-center text-center gap-3">
                    {session.tokenNumber && (
                      <div className="w-full rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 p-3 text-center space-y-0.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-sky-300">
                          {t('yourLiveTokenTitle')}
                        </p>
                        <p className="text-2xl font-extrabold font-mono text-[#0B192C] dark:text-white tabular-nums">
                          {session.tokenNumber}
                        </p>
                        <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          {session.assignedCounter ?? 'Counter 01'} ·{' '}
                          {session.queuePosition === 0 || session.calledAt
                            ? t('nowServingLabel')
                            : session.queuePosition
                              ? t('queuePositionLabel', { pos: session.queuePosition })
                              : tStatus(session.status)}
                        </p>
                      </div>
                    )}
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{t('showQrAtCounter')}</p>
                    <QrCodeGraphic value={session.qrPayload} size={136} label={session.trolleyNumber} />
                    <button
                      type="button"
                      disabled={removingTrolley}
                      onClick={requestRemoveTrolley}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {t('removeSpecificTrolley', { trolley: session.trolleyNumber })}
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-12">
              <LiveCounterTokenBoard
                counters={counterBoard}
                highlightCounter={session?.assignedCounter}
                highlightTokenNumber={session?.tokenNumber}
                compact
              />
            </div>
          </div>
        )}

        {/* TAB 3: TROLLEY QR CODES */}
        {activeTab === 'trolley' && (
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('trolleyRegistryTitle')}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('trolleyRegistryDesc')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScannerMode('trolley')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  {t('scanTrolleyCamera')}
                </button>
                {session && (
                  <button
                    type="button"
                    disabled={removingTrolley}
                    onClick={requestRemoveTrolley}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg whitespace-nowrap disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t('removeTrolley')}
                  </button>
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {trolleys.map((tItem) => {
                const isMine = session?.trolleyId === tItem.id;
                const isAvailable = tItem.status === 'available';
                return (
                  <div
                    key={tItem.id}
                    className={`border rounded-2xl p-5 flex flex-col items-center text-center gap-4 transition-colors ${
                      isMine
                        ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/30 dark:border-blue-500'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13233A]'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-[#0B192C] dark:text-white">{tItem.trolleyNumber}</span>
                      <span
                        className={`font-semibold ${
                          isMine
                            ? 'text-blue-700 dark:text-sky-400'
                            : isAvailable
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isMine ? t('connectedToYou') : isAvailable ? t('available') : t('inUse')}
                      </span>
                    </div>

                    <QrCodeGraphic value={tItem.qrPayload} size={140} label={tItem.qrPayload} />

                    {isMine ? (
                      <button
                        type="button"
                        disabled={removingTrolley}
                        onClick={requestRemoveTrolley}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-semibold rounded-xl transition-colors text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {t('removeShort', { trolley: tItem.trolleyNumber })}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!isAvailable || Boolean(session)}
                        onClick={() =>
                          void handleConnectTrolley(tItem.qrPayload).catch((err) =>
                            setError(err instanceof Error ? err.message : 'Unable to connect trolley.'),
                          )
                        }
                        className="w-full py-2 px-4 text-xs font-semibold rounded-xl transition-colors bg-[#0B192C] dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500"
                      >
                        {session
                          ? t('removeCurrentFirst')
                          : isAvailable
                            ? t('connectSpecificTrolley', { trolley: tItem.trolleyNumber })
                            : t('occupied')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: SHOPPING HISTORY */}
        {activeTab === 'history' && (
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xs">
            <div>
              <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('shoppingHistoryTitle')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('shoppingHistoryDesc')}</p>
            </div>

            {history.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">{t('noHistoryBills')}</div>
            ) : (
              <div className="space-y-4">
                {history.map((bill) => (
                  <div
                    key={bill.id}
                    className="border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 bg-white dark:bg-[#13233A]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0B192C] dark:text-white">
                          <span className="font-mono">{bill.billNumber}</span>
                          {bill.tokenNumber && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-blue-700 dark:text-sky-400">
                                {t('thTokenNo')} {bill.tokenNumber}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>
                            {t('trolleyLabel')} {bill.trolleyNumber}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {new Date(bill.createdAt).toLocaleString()} · {t('verifiedBy')} {bill.shopkeeperName} (
                          {bill.counterNumber})
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-lg font-extrabold text-blue-700 dark:text-sky-400 tabular-nums">
                          {formatCurrency(bill.totalAmount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedReceipt(bill)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B192C] dark:text-white bg-slate-100 dark:bg-[#0B192C] hover:bg-slate-200 dark:hover:bg-[#1E3352] border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          {t('viewReceiptBtn')}
                        </button>
                      </div>
                    </div>

                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-1.5">
                      {bill.items.map((item, idx) => (
                        <div
                          key={`${bill.id}-${idx}`}
                          className="flex justify-between text-xs text-slate-700 dark:text-slate-300"
                        >
                          <span>
                            {item.productName} <span className="text-slate-400">× {item.quantity}</span>
                          </span>
                          <span className="font-mono tabular-nums">{formatCurrency(item.lineTotal)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: CUSTOMER PROFILE */}
        {activeTab === 'profile' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xs">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('customerProfileTitle')}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {t('customerIdLabel')} {user.userCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  className="px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg"
                >
                  {t('logout')}
                </button>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="space-y-1">
                  <label htmlFor="prof-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t('fullName')}
                  </label>
                  <input
                    id="prof-name"
                    type="text"
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prof-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t('emailAddress')}
                  </label>
                  <input
                    id="prof-email"
                    type="email"
                    required
                    value={profileEmail}
                    onChange={(e) => setProfileEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prof-mobile" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t('mobileNumber')}
                  </label>
                  <input
                    id="prof-mobile"
                    type="tel"
                    required
                    value={profileMobile}
                    onChange={(e) => setProfileMobile(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl transition-colors"
                >
                  {savingProfile ? t('saving') : t('saveProfileChanges')}
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
              <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('recentReceiptsSummary')}</h2>
              {history.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">{t('noReceiptsYet')}</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {history.slice(0, 5).map((b) => (
                    <div key={b.id} className="py-3 flex items-center justify-between text-sm">
                      <div>
                        <p className="font-semibold text-[#0B192C] dark:text-white font-mono">{b.billNumber}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {new Date(b.createdAt).toLocaleDateString()} · {b.trolleyNumber}
                        </p>
                      </div>
                      <span className="font-bold text-blue-700 dark:text-sky-400 tabular-nums">
                        {formatCurrency(b.totalAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {scannerMode === 'trolley' && (
        <CameraScannerModal
          mode="trolley"
          title={t('scannerModalTrolleyTitle')}
          subtitle={t('scannerModalTrolleySubtitle')}
          quickSamples={trolleys
            .filter((tItem) => tItem.status === 'available')
            .slice(0, 4)
            .map((tItem) => ({ label: tItem.trolleyNumber, code: tItem.qrPayload }))}
          onDetected={handleConnectTrolley}
          onClose={() => setScannerMode(null)}
        />
      )}

      {scannerMode === 'barcode' && (
        <CameraScannerModal
          mode="barcode"
          title={t('scannerModalBarcodeTitle')}
          subtitle={t('scannerModalBarcodeSubtitle', { trolley: session?.trolleyNumber ?? '' })}
          quickSamples={products.slice(0, 4).map((p) => ({ label: p.name.split(' ')[0], code: p.barcode }))}
          onDetected={handleScanBarcode}
          onClose={() => setScannerMode(null)}
        />
      )}
      {selectedReceipt && <BillReceiptModal bill={selectedReceipt} onClose={() => setSelectedReceipt(null)} />}
    </div>
  );
};
