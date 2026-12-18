import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Minus,
  Plus,
  QrCode,
  Radio,
  Receipt,
  ScanBarcode,
  ShoppingCart,
  Store,
  Ticket,
  Trash2,
} from 'lucide-react';
import { api, createScopedApi } from '../services/api.ts';
import { connectMallRealtime } from '../services/realtime.ts';
import { formatCurrency } from '../shared/cartLogic.ts';
import type {
  AuthUser,
  BillRecord,
  CounterLiveBoardEntry,
  Product,
  RealtimeEventPayload,
  ShoppingSession,
  Trolley,
} from '../shared/types.ts';
import { BillReceiptModal } from './BillReceiptModal.tsx';
import { PreferencesControls, usePreferences } from './PreferencesContext.tsx';
import { ProductVisual } from './ProductVisual.tsx';

interface LiveSyncTryViewProps {
  onBack: () => void;
  onOpenReports: () => void;
}

interface SyncFeedEntry {
  id: string;
  time: string;
  text: string;
}

export const LiveSyncTryView: React.FC<LiveSyncTryViewProps> = ({ onBack, onOpenReports }) => {
  const { t, tStatus } = usePreferences();
  const tRef = useRef(t);
  tRef.current = t;

  const [mobilePane, setMobilePane] = useState<'customer' | 'shopkeeper'>('customer');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Independent scoped auth tokens so Customer and Shopkeeper run simultaneously in real time
  const customerTokenRef = useRef<string | null>(null);
  const shopkeeperTokenRef = useRef<string | null>(null);
  const customerApi = useMemo(() => createScopedApi(() => customerTokenRef.current), []);
  const shopkeeperApi = useMemo(() => createScopedApi(() => shopkeeperTokenRef.current), []);

  const [customerUser, setCustomerUser] = useState<AuthUser | null>(null);
  const [shopkeeperUser, setShopkeeperUser] = useState<AuthUser | null>(null);
  const [customerWsReady, setCustomerWsReady] = useState(false);
  const [shopkeeperWsReady, setShopkeeperWsReady] = useState(false);

  // Customer pane state
  const [products, setProducts] = useState<Product[]>([]);
  const [trolleys, setTrolleys] = useState<Trolley[]>([]);
  const [customerSession, setCustomerSession] = useState<ShoppingSession | null>(null);
  const [quickBarcode, setQuickBarcode] = useState('');
  const [selectedTrolleyChoice, setSelectedTrolleyChoice] = useState('TRL-101');
  const [busyAction, setBusyAction] = useState(false);

  // Shopkeeper pane state
  const [activeSessions, setActiveSessions] = useState<ShoppingSession[]>([]);
  const [counterBoard, setCounterBoard] = useState<CounterLiveBoardEntry[]>([]);
  const [selectedShopSessionId, setSelectedShopSessionId] = useState<number | null>(null);
  const [verifiedItemIds, setVerifiedItemIds] = useState<Record<number, boolean>>({});
  const [paymentMode, setPaymentMode] = useState('Demo UPI');
  const [lastCompletedBill, setLastCompletedBill] = useState<BillRecord | null>(null);
  const [modalBill, setModalBill] = useState<BillRecord | null>(null);
  const [syncFeed, setSyncFeed] = useState<SyncFeedEntry[]>([]);

  const appendFeed = useCallback((text: string) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setSyncFeed((prev) => [{ id: `${Date.now()}-${Math.random()}`, time, text }, ...prev].slice(0, 6));
  }, []);

  const refreshShopkeeperState = useCallback(async () => {
    if (!shopkeeperTokenRef.current) return;
    try {
      const ov = await shopkeeperApi.shopkeeper.getOverview();
      setTrolleys(ov.trolleys);
      setActiveSessions(ov.activeSessions);
      setCounterBoard(ov.counterBoard ?? []);
      setSelectedShopSessionId((prev) => {
        if (prev && ov.activeSessions.some((s) => s.id === prev)) return prev;
        return ov.activeSessions[0]?.id ?? null;
      });
    } catch {
      // Ignore transient refresh failures during reconnect
    }
  }, [shopkeeperApi]);

  const refreshCustomerState = useCallback(async () => {
    if (!customerTokenRef.current) return;
    try {
      const [prodRes, trolRes, sesRes] = await Promise.all([
        customerApi.shared.listProducts(),
        customerApi.shared.listTrolleys(),
        customerApi.customer.getSession(),
      ]);
      setProducts(prodRes.products);
      setTrolleys(trolRes.trolleys);
      setCustomerSession(sesRes.session);
      setCounterBoard(sesRes.counterBoard ?? []);
    } catch {
      // Ignore transient refresh failures during reconnect
    }
  }, [customerApi]);

  // Bootstrap dual demo sessions + dual real WebSockets
  useEffect(() => {
    let cancelled = false;
    let closeCustomerWs: (() => void) | null = null;
    let closeShopkeeperWs: (() => void) | null = null;

    const handleCustomerEvent = (event: RealtimeEventPayload) => {
      if (event.type === 'sync:cart' || event.type === 'sync:counter') {
        setCustomerSession(event.payload.session);
        setCounterBoard(event.payload.counterBoard);
        if (event.payload.action === 'checkout_completed') {
          setCustomerSession(null);
          void refreshCustomerState();
        }
      } else if (event.type === 'sync:catalog') {
        void refreshCustomerState();
      }
    };

    const handleShopkeeperEvent = (event: RealtimeEventPayload) => {
      if (event.type === 'sync:cart') {
        setCounterBoard(event.payload.counterBoard);
        const { action, trolleyNumber, productName, quantity, session } = event.payload;
        if (action === 'trolley_connected') {
          appendFeed(tRef.current('liveSyncTrolleyWaiting', { trolley: trolleyNumber }));
        } else if (
          (action === 'item_scanned' || action === 'item_updated' || action === 'item_removed') &&
          productName
        ) {
          appendFeed(tRef.current('liveSyncItemEvent', { product: productName, qty: quantity ?? 0, trolley: trolleyNumber }));
        } else if (action === 'ready_for_billing' && session?.tokenNumber) {
          appendFeed(
            tRef.current('liveSyncReadyEvent', {
              token: session.tokenNumber,
              trolley: trolleyNumber,
              counter: session.assignedCounter ?? 'Counter 01',
            }),
          );
        }
        if (session) {
          setSelectedShopSessionId(session.id);
        }
        void refreshShopkeeperState();
      } else if (event.type === 'sync:counter') {
        setCounterBoard(event.payload.counterBoard);
        if (event.payload.action === 'session_verified') {
          appendFeed(
            tRef.current('liveSyncVerifiedEvent', {
              trolley: event.payload.trolleyNumber,
              token: event.payload.tokenNumber ?? '',
            }),
          );
        } else if (event.payload.action === 'checkout_completed' && event.payload.bill) {
          appendFeed(
            tRef.current('liveSyncPaidEvent', {
              bill: event.payload.bill.billNumber,
              total: formatCurrency(event.payload.bill.totalAmount),
            }),
          );
        }
        void refreshShopkeeperState();
      } else if (event.type === 'sync:catalog') {
        void refreshShopkeeperState();
      }
    };

    const init = async () => {
      setLoading(true);
      setError(null);
      try {
        const [custAuth, shopAuth] = await Promise.all([
          api.auth.demoLogin('customer'),
          api.auth.demoLogin('shopkeeper'),
        ]);
        if (cancelled) return;

        customerTokenRef.current = custAuth.token;
        shopkeeperTokenRef.current = shopAuth.token;
        setCustomerUser(custAuth.user);
        setShopkeeperUser(shopAuth.user);

        const [prodRes, custSesRes, shopOvRes] = await Promise.all([
          customerApi.shared.listProducts(),
          customerApi.customer.getSession(),
          shopkeeperApi.shopkeeper.getOverview(),
        ]);
        if (cancelled) return;

        setProducts(prodRes.products);
        setCustomerSession(custSesRes.session);
        setTrolleys(shopOvRes.trolleys);
        setActiveSessions(shopOvRes.activeSessions);
        setCounterBoard(shopOvRes.counterBoard ?? []);
        const firstAvailable = shopOvRes.trolleys.find((tr) => tr.status === 'available');
        if (firstAvailable) {
          setSelectedTrolleyChoice(firstAvailable.trolleyNumber);
        }
        setSelectedShopSessionId(custSesRes.session?.id ?? shopOvRes.activeSessions[0]?.id ?? null);

        closeCustomerWs = connectMallRealtime(custAuth.token, {
          onEvent: handleCustomerEvent,
          onStatusChange: setCustomerWsReady,
          onReconnect: () => void refreshCustomerState(),
        });
        closeShopkeeperWs = connectMallRealtime(shopAuth.token, {
          onEvent: handleShopkeeperEvent,
          onStatusChange: setShopkeeperWsReady,
          onReconnect: () => void refreshShopkeeperState(),
        });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to start Live Sync demo.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void init();

    return () => {
      cancelled = true;
      closeCustomerWs?.();
      closeShopkeeperWs?.();
    };
  }, [appendFeed, customerApi, refreshCustomerState, refreshShopkeeperState, shopkeeperApi]);

  const selectedShopSession = useMemo(
    () => activeSessions.find((s) => s.id === selectedShopSessionId) ?? activeSessions[0] ?? null,
    [activeSessions, selectedShopSessionId],
  );

  const handleConnectTrolley = async (trolleyCode: string) => {
    setError(null);
    setLastCompletedBill(null);
    setBusyAction(true);
    try {
      const res = await customerApi.customer.connectTrolley(trolleyCode);
      setCustomerSession(res.session);
      setSelectedShopSessionId(res.session.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect trolley.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemoveTrolley = async () => {
    setError(null);
    setBusyAction(true);
    try {
      await customerApi.customer.disconnectTrolley();
      setCustomerSession(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove trolley.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleScanBarcode = async (barcode: string) => {
    setError(null);
    setBusyAction(true);
    try {
      const res = await customerApi.customer.scanBarcode(barcode);
      setCustomerSession(res.session);
      setQuickBarcode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode scan failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleUpdateQty = async (productId: number, quantity: number) => {
    setError(null);
    try {
      const res = await customerApi.customer.updateCartQuantity(productId, quantity);
      setCustomerSession(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update quantity.');
    }
  };

  const handleReadyForBilling = async () => {
    setError(null);
    setBusyAction(true);
    try {
      const res = await customerApi.customer.markReadyForBilling();
      setCustomerSession(res.session);
      setCounterBoard(res.counterBoard ?? []);
      setSelectedShopSessionId(res.session.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request billing token.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCallNextToken = async () => {
    setError(null);
    setBusyAction(true);
    try {
      const res = await shopkeeperApi.shopkeeper.callNextToken();
      setSelectedShopSessionId(res.session.id);
      setCounterBoard(res.counterBoard ?? []);
      await refreshShopkeeperState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No waiting tokens right now.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleVerifyShopSession = async () => {
    if (!selectedShopSession) return;
    setError(null);
    setBusyAction(true);
    try {
      const res = await shopkeeperApi.shopkeeper.verifySession(selectedShopSession.id);
      const checked: Record<number, boolean> = {};
      for (const item of res.session.items) {
        checked[item.productId] = true;
      }
      setVerifiedItemIds(checked);
      setCounterBoard(res.counterBoard ?? []);
      await refreshShopkeeperState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCheckout = async () => {
    if (!selectedShopSession) return;
    setError(null);
    setBusyAction(true);
    try {
      const res = await shopkeeperApi.shopkeeper.checkoutSession(selectedShopSession.id, paymentMode);
      setLastCompletedBill(res.bill);
      setCounterBoard(res.counterBoard ?? []);
      setVerifiedItemIds({});
      await Promise.all([refreshCustomerState(), refreshShopkeeperState()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const wsBothConnected = customerWsReady && shopkeeperWsReady;
  const availableTrolleys = trolleys.filter((tr) => tr.status === 'available');
  const effectiveTrolleyChoice = availableTrolleys.some((tr) => tr.trolleyNumber === selectedTrolleyChoice)
    ? selectedTrolleyChoice
    : (availableTrolleys[0]?.trolleyNumber ?? selectedTrolleyChoice);
  const waitingTokensCount = activeSessions.filter((s) => s.status === 'ready_for_billing').length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#07111E] text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200">
      {/* Header */}
      <header className="bg-[#0B192C] text-white sticky top-0 z-30 border-b border-slate-800 shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('backToMall')}</span>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/assets/aistudio/file_00000000449c82119cebf32a736fd622_eb1080c8.png"
                alt="SMART MALL icon"
                className="w-7 h-7 rounded-md object-contain bg-white p-0.5 shrink-0"
              />
              <span className="text-sm sm:text-base font-extrabold tracking-tight truncate">{t('liveSyncTitle')}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border ${
                wsBothConnected
                  ? 'bg-emerald-950/60 border-emerald-700 text-emerald-300'
                  : 'bg-amber-950/60 border-amber-700 text-amber-300'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {wsBothConnected ? t('liveSyncConnectedBadge') : t('liveSyncReconnectingBadge')}
            </span>
            <PreferencesControls variant="navy" compact />
            <button
              type="button"
              onClick={onOpenReports}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg whitespace-nowrap shrink-0"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('openBillingHistoryReportsBtn')}</span>
            </button>
          </div>
        </div>

        {/* Mobile pane switcher */}
        <div className="lg:hidden grid grid-cols-2 border-t border-slate-800 bg-[#0B192C]">
          <button
            type="button"
            onClick={() => setMobilePane('customer')}
            className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 ${
              mobilePane === 'customer' ? 'text-white border-blue-400' : 'text-slate-400 border-transparent'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            {t('customerPaneMobileTab')}
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('shopkeeper')}
            className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 ${
              mobilePane === 'shopkeeper' ? 'text-white border-blue-400' : 'text-slate-400 border-transparent'
            }`}
          >
            <Store className="w-3.5 h-3.5" />
            {t('shopkeeperPaneMobileTab', { count: activeSessions.length })}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 space-y-5">
        <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
          <div className="space-y-0.5 min-w-0">
            <p className="text-sm font-semibold text-[#0B192C] dark:text-white">{t('liveSyncSubtitle')}</p>
            <p className="text-xs text-blue-700 dark:text-sky-400 font-medium">{t('liveSyncStepHint')}</p>
          </div>
          <button
            type="button"
            onClick={onOpenReports}
            className="sm:hidden inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 dark:bg-blue-600 rounded-lg"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            {t('openBillingHistoryReportsBtn')}
          </button>
        </section>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 font-medium"
          >
            {error}
          </div>
        )}

        {lastCompletedBill && (
          <section className="bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div className="text-sm">
                <p className="font-bold text-emerald-950 dark:text-emerald-200">
                  {t('liveSyncCheckoutNotice', {
                    bill: lastCompletedBill.billNumber,
                    token: lastCompletedBill.tokenNumber ?? '—',
                  })}
                </p>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 tabular-nums">
                  {lastCompletedBill.trolleyNumber} · {lastCompletedBill.counterNumber} ·{' '}
                  {formatCurrency(lastCompletedBill.totalAmount)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setModalBill(lastCompletedBill)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B192C] dark:text-white bg-white dark:bg-[#13233A] border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <Receipt className="w-3.5 h-3.5" />
                {t('viewReceiptBtn')}
              </button>
              <button
                type="button"
                onClick={onOpenReports}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 rounded-lg"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                {t('openBillingHistoryReportsBtn')}
              </button>
            </div>
          </section>
        )}

        {loading ? (
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 h-96 rounded-2xl bg-slate-200 dark:bg-[#0F1C2E] animate-pulse" />
            <div className="lg:col-span-6 h-96 rounded-2xl bg-slate-200 dark:bg-[#0F1C2E] animate-pulse" />
          </div>
        ) : (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            {/* LEFT PANE: CUSTOMER APP */}
            <section
              className={`lg:col-span-6 space-y-4 min-w-0 ${mobilePane === 'customer' ? 'block' : 'hidden lg:block'}`}
            >
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                      <ShoppingCart className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-[#0B192C] dark:text-white truncate">
                        {t('customerLivePaneTitle')}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {customerUser?.name} ({customerUser?.userCode})
                      </p>
                    </div>
                  </div>
                  {customerSession && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleRemoveTrolley()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {t('removeTrolley')}
                    </button>
                  )}
                </div>

                {/* Trolley Connect Bar */}
                {!customerSession ? (
                  <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-3">
                    <p className="text-xs font-semibold text-[#0B192C] dark:text-white">{t('noTrolleyDesc')}</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={effectiveTrolleyChoice}
                        onChange={(e) => setSelectedTrolleyChoice(e.target.value)}
                        aria-label={t('navTrolleyQr')}
                        className="flex-1 px-3 py-2 text-xs font-mono font-semibold bg-white dark:bg-[#0B192C] border border-slate-300 dark:border-slate-700 rounded-lg"
                      >
                        {(availableTrolleys.length > 0 ? availableTrolleys : trolleys).map((tr) => (
                          <option key={tr.id} value={tr.trolleyNumber} disabled={tr.status !== 'available'}>
                            {tr.trolleyNumber} ({tr.status === 'available' ? t('available') : t('inUse')})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busyAction || availableTrolleys.length === 0}
                        onClick={() => void handleConnectTrolley(effectiveTrolleyChoice)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 rounded-lg whitespace-nowrap disabled:opacity-40"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        {t('connectSpecificTrolley', { trolley: effectiveTrolleyChoice })}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13233A] border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-extrabold text-blue-700 dark:text-sky-400">
                        {customerSession.trolleyNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize font-semibold">{tStatus(customerSession.status)}</span>
                      {customerSession.tokenNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                            <Ticket className="w-3.5 h-3.5" />
                            {customerSession.tokenNumber} ({customerSession.assignedCounter})
                          </span>
                        </>
                      )}
                    </div>
                    <span className="text-sm font-extrabold text-[#0B192C] dark:text-white tabular-nums">
                      {formatCurrency(customerSession.totals.estimatedTotal)}
                    </span>
                  </div>
                )}

                {/* Barcode Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (quickBarcode.trim()) void handleScanBarcode(quickBarcode.trim());
                  }}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    value={quickBarcode}
                    onChange={(e) => setQuickBarcode(e.target.value)}
                    disabled={!customerSession || busyAction}
                    placeholder={customerSession ? t('barcodePlaceholderReady') : t('barcodePlaceholderLocked')}
                    aria-label="Live sync barcode input"
                    className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#13233A] border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!customerSession || !quickBarcode.trim() || busyAction}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 rounded-lg whitespace-nowrap disabled:opacity-40"
                  >
                    {t('addByBarcode')}
                  </button>
                </form>

                {/* Quick Scan Shelf Items */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t('quickScanCatalogTitle')}
                  </h3>
                  <div className="grid sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto overflow-x-hidden pr-0.5">
                    {products.slice(0, 8).map((prod) => {
                      const inCart = customerSession?.items.find((i) => i.productId === prod.id);
                      const outOfStock = prod.stock <= 0;
                      return (
                        <div
                          key={prod.id}
                          className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13233A] flex items-center justify-between gap-2 min-w-0 overflow-hidden"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                              <ProductVisual imageUrl={prod.imageUrl} name={prod.name} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-[#0B192C] dark:text-white truncate">{prod.name}</p>
                              <p className="text-[11px] font-semibold text-blue-700 dark:text-sky-400 tabular-nums">
                                {formatCurrency(prod.price)}
                              </p>
                            </div>
                          </div>

                          {inCart ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`Decrease ${prod.name}`}
                                onClick={() => void handleUpdateQty(prod.id, inCart.quantity - 1)}
                                className="w-7 h-7 flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B192C]"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-6 text-center text-xs font-bold tabular-nums">{inCart.quantity}</span>
                              <button
                                type="button"
                                aria-label={`Increase ${prod.name}`}
                                disabled={inCart.quantity >= prod.stock}
                                onClick={() => void handleUpdateQty(prod.id, inCart.quantity + 1)}
                                className="w-7 h-7 flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B192C] disabled:opacity-40"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={!customerSession || outOfStock || busyAction}
                              onClick={() => void handleScanBarcode(prod.barcode)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 rounded-lg shrink-0"
                            >
                              <ScanBarcode className="w-3.5 h-3.5" />
                              {t('scanBtn')}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Customer Live Cart Totals + Complete Shopping */}
                {customerSession && customerSession.items.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        {t('productsUnique', { count: customerSession.totals.uniqueCount })} ·{' '}
                        {t('unitsCount', { count: customerSession.totals.itemCount })}
                      </span>
                      <span className="text-sm font-extrabold text-[#0B192C] dark:text-white tabular-nums">
                        {t('estimatedTotal')}: {formatCurrency(customerSession.totals.estimatedTotal)}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleReadyForBilling()}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {customerSession.status === 'ready_for_billing' ? t('sentToCounter') : t('completeShoppingBtn')}
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* RIGHT PANE: SHOPKEEPER COUNTER (LIVE RECEIVER) */}
            <section
              className={`lg:col-span-6 space-y-4 min-w-0 ${mobilePane === 'shopkeeper' ? 'block' : 'hidden lg:block'}`}
            >
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#0B192C] dark:bg-slate-800 text-white flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-[#0B192C] dark:text-white truncate">
                        {t('shopkeeperLivePaneTitle')}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {shopkeeperUser?.name} · {shopkeeperUser?.counterNumber ?? 'Counter 01'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction || waitingTokensCount === 0}
                    onClick={() => void handleCallNextToken()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-40 rounded-lg whitespace-nowrap"
                  >
                    <Ticket className="w-3.5 h-3.5" />
                    {t('callNextTokenBtn')}
                  </button>
                </div>

                {/* Live Sync Feed */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13233A] border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#0B192C] dark:text-white">
                    <span className="inline-flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-blue-700 dark:text-sky-400" />
                      {t('liveSyncFeedTitle')}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {counterBoard[0]?.currentTokenNumber
                        ? `${t('nowServingLabel')}: ${counterBoard[0].currentTokenNumber}`
                        : counterBoard[0]?.nextTokenNumber
                          ? `${t('nextTokenLabel')}: ${counterBoard[0].nextTokenNumber}`
                          : t('counterIdleReady')}
                    </span>
                  </div>
                  {syncFeed.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t('liveSyncFeedEmpty')}</p>
                  ) : (
                    <ul className="space-y-1 max-h-24 overflow-y-auto">
                      {syncFeed.map((entry) => (
                        <li key={entry.id} className="text-xs flex items-baseline justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-200 truncate">{entry.text}</span>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0">{entry.time}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Active Trolleys Selector */}
                {activeSessions.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {activeSessions.map((ses) => {
                      const isSel = selectedShopSession?.id === ses.id;
                      return (
                        <button
                          key={ses.id}
                          type="button"
                          onClick={() => setSelectedShopSessionId(ses.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                            isSel
                              ? 'bg-blue-700 text-white border-blue-700 dark:bg-blue-600'
                              : 'bg-slate-50 dark:bg-[#13233A] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <span className="font-mono">{ses.trolleyNumber}</span>
                          {ses.tokenNumber ? ` · ${ses.tokenNumber}` : ''} ({ses.totals.itemCount})
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Selected Trolley Live Cart Table */}
                {!selectedShopSession ? (
                  <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
                    <QrCode className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                    <p>{t('noActiveTrolleys')}</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-blue-50/70 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-800 rounded-xl p-3">
                      <div className="space-y-0.5">
                        <p className="font-bold text-[#0B192C] dark:text-white">
                          {selectedShopSession.trolleyNumber} · {selectedShopSession.customerName}
                          {selectedShopSession.tokenNumber ? ` · ${selectedShopSession.tokenNumber}` : ''}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 capitalize">
                          {tStatus(selectedShopSession.status)}
                          {selectedShopSession.assignedCounter ? ` · ${selectedShopSession.assignedCounter}` : ''}
                        </p>
                      </div>
                      <span className="text-base font-extrabold text-blue-700 dark:text-sky-400 tabular-nums">
                        {formatCurrency(selectedShopSession.totals.estimatedTotal)}
                      </span>
                    </div>

                    {selectedShopSession.items.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        {t('noProductsScannedYet')}
                      </p>
                    ) : (
                      <>
                        <div className="overflow-x-auto max-h-60 overflow-y-auto">
                          <table className="w-full text-xs text-left">
                            <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                              <tr>
                                <th className="py-2 pr-2">{t('thCheck')}</th>
                                <th className="py-2 pr-3">{t('thProduct')}</th>
                                <th className="py-2 pr-3 text-right">{t('thQty')}</th>
                                <th className="py-2 pr-3 text-right">{t('thPrice')}</th>
                                <th className="py-2 text-right">{t('thTotal')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {selectedShopSession.items.map((item) => {
                                const isChecked =
                                  selectedShopSession.status === 'verified' || Boolean(verifiedItemIds[item.productId]);
                                return (
                                  <tr key={item.productId}>
                                    <td className="py-2 pr-2">
                                      <input
                                        type="checkbox"
                                        aria-label={`Verify ${item.productName}`}
                                        checked={isChecked}
                                        onChange={(e) =>
                                          setVerifiedItemIds((prev) => ({
                                            ...prev,
                                            [item.productId]: e.target.checked,
                                          }))
                                        }
                                        className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-700"
                                      />
                                    </td>
                                    <td className="py-2 pr-3 font-semibold text-[#0B192C] dark:text-white">
                                      {item.productName}
                                    </td>
                                    <td className="py-2 pr-3 text-right font-bold tabular-nums">{item.quantity}</td>
                                    <td className="py-2 pr-3 text-right tabular-nums">
                                      {formatCurrency(item.unitPrice)}
                                    </td>
                                    <td className="py-2 text-right font-bold tabular-nums">
                                      {formatCurrency(item.lineTotal)}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <select
                            aria-label={t('demoPaymentLabel')}
                            value={paymentMode}
                            onChange={(e) => setPaymentMode(e.target.value)}
                            className="px-3 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A]"
                          >
                            <option value="Demo UPI">Demo UPI</option>
                            <option value="Demo Cashless">Demo Cashless</option>
                            <option value="Demo Card">Demo Card</option>
                            <option value="Demo Cash">Demo Cash</option>
                          </select>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={busyAction || selectedShopSession.status === 'verified'}
                              onClick={() => void handleVerifyShopSession()}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B192C] dark:text-slate-100 bg-slate-100 dark:bg-[#16263D] border border-slate-200 dark:border-slate-700 rounded-xl disabled:opacity-50"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5 text-blue-700 dark:text-sky-400" />
                              {selectedShopSession.status === 'verified'
                                ? t('sessionVerifiedBtn')
                                : t('markSessionCheckedBtn')}
                            </button>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleCheckout()}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 rounded-xl disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {t('generateDemoBillBtn')}
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {modalBill && <BillReceiptModal bill={modalBill} onClose={() => setModalBill(null)} />}
    </div>
  );
};
