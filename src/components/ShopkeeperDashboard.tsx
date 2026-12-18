import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  LogOut,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShoppingCart,
  Ticket,
} from 'lucide-react';
import { api, getAuthToken } from '../services/api.ts';
import { connectMallRealtime } from '../services/realtime.ts';
import { billsToCsv, filterBills, formatCurrency } from '../shared/cartLogic.ts';
import type { AuthUser, BillRecord, CounterLiveBoardEntry, ShoppingSession, Trolley } from '../shared/types.ts';
import { BillReceiptModal } from './BillReceiptModal.tsx';
import { CameraScannerModal } from './CameraScannerModal.tsx';
import { LiveCounterTokenBoard } from './LiveCounterTokenBoard.tsx';
import { PreferencesControls, usePreferences } from './PreferencesContext.tsx';
import { ProductVisual } from './ProductVisual.tsx';

interface ShopkeeperDashboardProps {
  user: AuthUser;
  onLogout: () => void;
  embedded?: boolean;
}

type ShopkeeperTab = 'counter' | 'trolleys' | 'completed';

export const ShopkeeperDashboard: React.FC<ShopkeeperDashboardProps> = ({
  user,
  onLogout,
  embedded = false,
}) => {
  const { t, tStatus } = usePreferences();

  const [tab, setTab] = useState<ShopkeeperTab>('counter');
  const [trolleys, setTrolleys] = useState<Trolley[]>([]);
  const [activeSessions, setActiveSessions] = useState<ShoppingSession[]>([]);
  const [completedBills, setCompletedBills] = useState<BillRecord[]>([]);
  const [counterBoard, setCounterBoard] = useState<CounterLiveBoardEntry[]>([]);
  const [selectedSession, setSelectedSession] = useState<ShoppingSession | null>(null);
  const [generatedBill, setGeneratedBill] = useState<BillRecord | null>(null);

  const [trolleySearch, setTrolleySearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [verifiedItemIds, setVerifiedItemIds] = useState<Record<number, boolean>>({});
  const [paymentMode, setPaymentMode] = useState('Demo Cashless');
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [callingNext, setCallingNext] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [billSearch, setBillSearch] = useState('');
  const [counterFilter, setCounterFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [receiptModalBill, setReceiptModalBill] = useState<BillRecord | null>(null);

  const loadOverview = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await api.shopkeeper.getOverview();
      setTrolleys(res.trolleys);
      setActiveSessions(res.activeSessions);
      setCompletedBills(res.completedBills);
      setCounterBoard(res.counterBoard ?? []);
      setSelectedSession((prev) => {
        if (!prev) return null;
        return res.activeSessions.find((s) => s.id === prev.id) ?? null;
      });
    } catch (err) {
      if (!quiet) setError(err instanceof Error ? err.message : 'Unable to load counter overview.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
    const token = getAuthToken();
    if (!token) return;
    return connectMallRealtime(token, {
      onEvent: (event) => {
        if (event.type === 'sync:cart' || event.type === 'sync:counter') {
          setCounterBoard(event.payload.counterBoard);
          void loadOverview(true);
        } else if (event.type === 'sync:catalog') {
          void loadOverview(true);
        }
      },
      onReconnect: () => {
        void loadOverview(true);
      },
    });
  }, [loadOverview]);

  const openTrolleyByCode = async (code: string) => {
    setError(null);
    setNotice(null);
    setGeneratedBill(null);
    const res = await api.shopkeeper.lookupTrolley(code);
    setScannerOpen(false);
    setTab('counter');
    if (!res.session) {
      setSelectedSession(null);
      setNotice(`Trolley ${res.trolley.trolleyNumber} is currently available with no active cart.`);
      return;
    }
    setSelectedSession(res.session);
    const checked: Record<number, boolean> = {};
    for (const item of res.session.items) {
      checked[item.productId] = res.session.status === 'verified';
    }
    setVerifiedItemIds(checked);
    setNotice(`Loaded ${res.session.trolleyNumber} (${res.session.items.length} products).`);
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trolleySearch.trim()) return;
    try {
      await openTrolleyByCode(trolleySearch.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trolley lookup failed.');
    }
  };

  const handleCallNextToken = async () => {
    setError(null);
    setNotice(null);
    setGeneratedBill(null);
    setCallingNext(true);
    try {
      const res = await api.shopkeeper.callNextToken();
      setSelectedSession(res.session);
      setCounterBoard(res.counterBoard ?? []);
      setTab('counter');
      const checked: Record<number, boolean> = {};
      for (const item of res.session.items) {
        checked[item.productId] = res.session.status === 'verified';
      }
      setVerifiedItemIds(checked);
      setNotice(
        `Called Token ${res.session.tokenNumber ?? ''} (${res.session.trolleyNumber}) to ${
          user.counterNumber ?? t('managerDesk')
        }.`,
      );
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to call next token.');
    } finally {
      setCallingNext(false);
    }
  };

  const handleVerifySession = async () => {
    if (!selectedSession) return;
    setError(null);
    setActionBusy(true);
    try {
      const res = await api.shopkeeper.verifySession(selectedSession.id);
      setSelectedSession(res.session);
      if (res.counterBoard) setCounterBoard(res.counterBoard);
      const checked: Record<number, boolean> = {};
      for (const item of res.session.items) {
        checked[item.productId] = true;
      }
      setVerifiedItemIds(checked);
      setNotice(`Trolley ${res.session.trolleyNumber} marked as verified.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCompleteCheckout = async () => {
    if (!selectedSession) return;
    setError(null);
    setActionBusy(true);
    try {
      const res = await api.shopkeeper.checkoutSession(selectedSession.id, paymentMode);
      setGeneratedBill(res.bill);
      if (res.counterBoard) setCounterBoard(res.counterBoard);
      setSelectedSession(null);
      setNotice(`Demo Bill ${res.bill.billNumber} generated! Trolley ${res.bill.trolleyNumber} is now available.`);
      await loadOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const filteredTrolleys = useMemo(() => {
    const q = trolleySearch.trim().toLowerCase();
    if (!q) return trolleys;
    return trolleys.filter(
      (tItem) =>
        tItem.trolleyNumber.toLowerCase().includes(q) ||
        (tItem.customerName ?? '').toLowerCase().includes(q) ||
        (tItem.customerCode ?? '').toLowerCase().includes(q),
    );
  }, [trolleys, trolleySearch]);

  const billCounters = useMemo(
    () => Array.from(new Set(completedBills.map((b) => b.counterNumber))).sort((a, b) => a.localeCompare(b)),
    [completedBills],
  );

  const billPayments = useMemo(
    () => Array.from(new Set(completedBills.map((b) => b.paymentMode))).sort((a, b) => a.localeCompare(b)),
    [completedBills],
  );

  const filteredCompletedBills = useMemo(
    () => filterBills(completedBills, billSearch, counterFilter, paymentFilter),
    [completedBills, billSearch, counterFilter, paymentFilter],
  );

  const handleExportCompletedCsv = () => {
    const csv = billsToCsv(filteredCompletedBills);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartmall-counter-bills-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pendingBillingCount = activeSessions.filter((s) => s.status !== 'completed').length;
  const activeTrolleyCount = trolleys.filter((tItem) => tItem.status !== 'available').length;
  const myCounterName = user.counterNumber ?? 'Manager Desk';
  const myCounterBoard = counterBoard.find((c) => c.counterNumber === myCounterName) ?? counterBoard[0] ?? null;
  const myLiveToken = myCounterBoard?.currentTokenNumber ?? myCounterBoard?.nextTokenNumber ?? null;
  const waitingQueueCount = activeSessions.filter((s) => s.status === 'ready_for_billing').length;

  return (
    <div
      className={
        embedded
          ? 'space-y-6'
          : 'min-h-screen bg-slate-50 dark:bg-[#07111E] text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200'
      }
    >
      {!embedded && (
        <header className="bg-[#0B192C] text-white sticky top-0 z-30 border-b border-slate-800 shadow-xs">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-base sm:text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0">
              <img
                src="/assets/aistudio/file_00000000449c82119cebf32a736fd622_eb1080c8.png"
                alt="SMART MALL icon"
                className="w-8 h-8 rounded-md object-contain bg-white p-0.5 shrink-0"
              />
              <span>SMART MALL</span>
            </span>

            <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300">
              {[
                { id: 'counter', label: t('navCounterBilling') },
                { id: 'trolleys', label: t('navAllTrolleys') },
                { id: 'completed', label: t('navCompletedBills') },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as ShopkeeperTab)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    tab === item.id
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

          <div className="lg:hidden flex items-center justify-around border-t border-slate-800 bg-[#0B192C] px-2 py-1.5">
            {[
              { id: 'counter', label: t('navCounterShort'), icon: ShoppingCart },
              { id: 'trolleys', label: t('navTrolleysShort'), icon: QrCode },
              { id: 'completed', label: t('navBillsShort'), icon: Receipt },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as ShopkeeperTab)}
                  className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded text-[11px] font-medium ${
                    tab === item.id ? 'text-blue-300' : 'text-slate-400'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </header>
      )}

      <div className={embedded ? 'space-y-6' : 'flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6'}>
        {/* Counter Context Bar & Quick Scan */}
        <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {t('shopkeeperLabel')}: {user.name}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{user.userCode}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-blue-700 dark:text-sky-400">
                {user.counterNumber ?? t('managerDesk')}
              </span>
            </div>
            <h1 className="text-xl font-bold text-[#0B192C] dark:text-white">{t('counterHeading')}</h1>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 w-full lg:w-auto">
            <form onSubmit={handleSearchSubmit} className="flex gap-2 w-full sm:w-auto">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={trolleySearch}
                  onChange={(e) => setTrolleySearch(e.target.value)}
                  placeholder={t('searchTrolleyPlaceholder')}
                  aria-label="Search trolley number"
                  className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white dark:focus:bg-[#162844]"
                />
              </div>
              <button
                type="submit"
                className="px-3.5 py-2 text-sm font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-700 dark:hover:bg-blue-600 rounded-lg whitespace-nowrap shrink-0"
              >
                {t('openCart')}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                disabled={callingNext || waitingQueueCount === 0}
                onClick={() => void handleCallNextToken()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2 text-sm font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-40 rounded-lg whitespace-nowrap"
              >
                <Ticket className="w-4 h-4 shrink-0" />
                {callingNext ? t('callingNextToken') : t('callNextTokenBtn')}
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  {t('scanTrolleyQr')}
                </button>

                <button
                  type="button"
                  onClick={() => void loadOverview(true)}
                  aria-label="Refresh counter overview"
                  className="shrink-0 p-2.5 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#16263D]"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {embedded && (
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-[#13233A] rounded-xl w-fit border border-slate-200 dark:border-slate-800">
            {[
              { id: 'counter', label: t('navCounterBilling') },
              { id: 'trolleys', label: t('navAllTrolleys') },
              { id: 'completed', label: t('navCompletedBills') },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as ShopkeeperTab)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-white dark:bg-blue-600 text-[#0B192C] dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#0B192C] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        {/* Counter KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('activeTrolleysKpi')}</p>
            <p className="text-2xl font-extrabold text-[#0B192C] dark:text-white tabular-nums mt-1">
              {activeTrolleyCount} / {trolleys.length}
            </p>
          </div>
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('pendingBillingQueue')}</p>
            <p className="text-2xl font-extrabold text-blue-700 dark:text-sky-400 tabular-nums mt-1">
              {pendingBillingCount}
            </p>
          </div>
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('completedBillsKpi')}</p>
            <p className="text-2xl font-extrabold text-[#0B192C] dark:text-white tabular-nums mt-1">
              {completedBills.length}
            </p>
          </div>
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {user.counterNumber ?? t('managerDesk')} · {t('liveTokenLabel')}
            </p>
            <p className="text-2xl font-extrabold font-mono text-blue-700 dark:text-sky-400 tabular-nums mt-1">
              {myLiveToken ?? '—'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {myCounterBoard?.currentTokenNumber
                ? `${t('nowServingLabel')} · ${myCounterBoard.currentTrolleyNumber ?? ''}`
                : myCounterBoard?.nextTokenNumber
                  ? `${t('nextTokenLabel')} · ${myCounterBoard.nextTrolleyNumber ?? ''}`
                  : t('counterIdleReady')}
            </p>
          </div>
        </div>

        <LiveCounterTokenBoard
          counters={counterBoard}
          highlightCounter={user.counterNumber}
          highlightTokenNumber={selectedSession?.tokenNumber}
          compact
        />

        {error && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-200 font-medium"
          >
            {error}
          </div>
        )}
        {notice && (
          <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-sm text-blue-900 dark:text-sky-200 font-medium flex justify-between gap-4">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline shrink-0">
              {t('dismiss')}
            </button>
          </div>
        )}

        {/* GENERATED DEMO BILL RECEIPT */}
        {generatedBill && (
          <section className="bg-white dark:bg-[#0F1C2E] border-2 border-emerald-600 dark:border-emerald-500 rounded-2xl p-6 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">
                    {t('demoBillGenerated')} · <span className="font-mono">{generatedBill.billNumber}</span>
                    {generatedBill.tokenNumber ? (
                      <span className="font-mono text-blue-700 dark:text-sky-400">
                        {' '}
                        · {generatedBill.tokenNumber}
                      </span>
                    ) : null}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('customerLabel')}: {generatedBill.customerName} ({generatedBill.customerCode}) ·{' '}
                    {t('trolleyLabel')} {generatedBill.trolleyNumber} · {generatedBill.counterNumber}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B192C] dark:text-white bg-slate-100 dark:bg-[#16263D] hover:bg-slate-200 dark:hover:bg-[#1E3352] rounded-lg"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {t('printBill')}
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratedBill(null)}
                  className="px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  {t('closeReceipt')}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-4">{t('thProduct')}</th>
                    <th className="py-2 pr-4">{t('thBarcode')}</th>
                    <th className="py-2 pr-4 text-right">{t('thQty')}</th>
                    <th className="py-2 pr-4 text-right">{t('thUnitPrice')}</th>
                    <th className="py-2 text-right">{t('thLineTotal')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {generatedBill.items.map((item, idx) => (
                    <tr key={`${generatedBill.id}-${idx}`}>
                      <td className="py-2.5 pr-4 font-medium text-[#0B192C] dark:text-white">{item.productName}</td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {item.barcode}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">{item.quantity}</td>
                      <td className="py-2.5 pr-4 text-right tabular-nums">{formatCurrency(item.unitPrice)}</td>
                      <td className="py-2.5 text-right font-semibold tabular-nums">{formatCurrency(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('paymentModeLabel')} {generatedBill.paymentMode} · {t('savedToHistoryNote')}
              </p>
              <div className="text-right space-y-1 text-sm">
                <p className="text-slate-600 dark:text-slate-300 tabular-nums">
                  {t('subtotal')}: {formatCurrency(generatedBill.subtotal)}
                </p>
                <p className="text-slate-600 dark:text-slate-300 tabular-nums">
                  {t('tax5Label')}: {formatCurrency(generatedBill.taxAmount)}
                </p>
                <p className="text-lg font-extrabold text-[#0B192C] dark:text-white tabular-nums">
                  {t('totalPaid')}: {formatCurrency(generatedBill.totalAmount)}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* TAB 1: COUNTER BILLING & VERIFICATION */}
        {tab === 'counter' && (
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Pending / Active Queue */}
            <div className="lg:col-span-4 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#0B192C] dark:text-white">{t('activePendingTrolleys')}</h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {t('liveCount', { count: activeSessions.length })}
                </span>
              </div>

              {loading ? (
                <div className="space-y-3">
                  {[1, 2].map((n) => (
                    <div key={n} className="h-20 bg-slate-100 dark:bg-[#13233A] rounded-xl animate-pulse" />
                  ))}
                </div>
              ) : activeSessions.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
                  <ShoppingCart className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p>{t('noActiveTrolleys')}</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeSessions.map((ses) => {
                    const isSelected = selectedSession?.id === ses.id;
                    return (
                      <button
                        key={ses.id}
                        type="button"
                        onClick={() => {
                          setSelectedSession(ses);
                          setVerifiedItemIds({});
                          setGeneratedBill(null);
                        }}
                        className={`w-full text-left p-4 rounded-xl border transition-colors space-y-1.5 ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/40 dark:border-blue-500'
                            : 'border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-500 bg-white dark:bg-[#13233A]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {ses.tokenNumber && (
                              <span className="font-mono text-xs font-extrabold text-blue-700 dark:text-sky-300 bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded">
                                {ses.tokenNumber}
                              </span>
                            )}
                            <span className="font-mono text-sm font-bold text-[#0B192C] dark:text-white truncate">
                              {ses.trolleyNumber}
                            </span>
                          </div>
                          <span
                            className={`text-xs font-semibold shrink-0 ${
                              ses.status === 'ready_for_billing'
                                ? 'text-blue-700 dark:text-sky-400'
                                : ses.status === 'verified'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {tStatus(ses.status)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {ses.customerName} · <span className="font-mono">{ses.customerCode}</span>
                          {ses.assignedCounter ? ` · ${ses.assignedCounter}` : ''}
                        </p>
                        <div className="flex items-center justify-between text-xs font-semibold text-[#0B192C] dark:text-white tabular-nums">
                          <span>{t('itemCountPlural', { count: ses.totals.itemCount })}</span>
                          <span>{formatCurrency(ses.totals.estimatedTotal)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Billing Verification & Checkout Panel */}
            <div className="lg:col-span-8 bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xs">
              {!selectedSession ? (
                <div className="py-16 text-center space-y-3">
                  <QrCode className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
                  <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('selectOrScanTrolleyTitle')}</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {t('selectOrScanTrolleyDesc')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl"
                  >
                    <QrCode className="w-4 h-4" />
                    {t('scanTrolleyQrCodeBtn')}
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        {selectedSession.tokenNumber && (
                          <>
                            <span className="font-mono font-extrabold text-blue-700 dark:text-sky-300 bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded">
                              {t('thTokenNo')} {selectedSession.tokenNumber}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="font-mono font-semibold text-blue-700 dark:text-sky-400">
                          {selectedSession.trolleyNumber}
                        </span>
                        {selectedSession.assignedCounter && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#0B192C] dark:text-slate-200">
                              {selectedSession.assignedCounter}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          {t('sessionPrefix')} {selectedSession.sessionCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{tStatus(selectedSession.status)}</span>
                      </div>
                      <h2 className="text-xl font-bold text-[#0B192C] dark:text-white">
                        {t('customerLabel')}: {selectedSession.customerName}{' '}
                        <span className="font-mono text-sm font-medium text-slate-500 dark:text-slate-400">
                          ({selectedSession.customerCode})
                        </span>
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t('mobileNumber')}: {selectedSession.customerMobile}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t('billTotalInclTax')}</p>
                      <p className="text-2xl font-extrabold text-blue-700 dark:text-sky-400 tabular-nums">
                        {formatCurrency(selectedSession.totals.estimatedTotal)}
                      </p>
                    </div>
                  </div>

                  {selectedSession.items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      {t('noProductsScannedYet')}
                    </p>
                  ) : (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                          <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                            <tr>
                              <th className="py-2.5 pr-3">{t('thCheck')}</th>
                              <th className="py-2.5 pr-4">{t('thProduct')}</th>
                              <th className="py-2.5 pr-4">{t('thBarcode')}</th>
                              <th className="py-2.5 pr-4 text-right">{t('thQty')}</th>
                              <th className="py-2.5 pr-4 text-right">{t('thPrice')}</th>
                              <th className="py-2.5 text-right">{t('thTotal')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {selectedSession.items.map((item) => {
                              const isChecked =
                                selectedSession.status === 'verified' || Boolean(verifiedItemIds[item.productId]);
                              return (
                                <tr key={item.productId} className="hover:bg-slate-50 dark:hover:bg-[#13233A]">
                                  <td className="py-3 pr-3">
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
                                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-blue-700 focus:ring-blue-600"
                                    />
                                  </td>
                                  <td className="py-3 pr-4">
                                    <div className="flex items-center gap-3">
                                      <div className="w-10 h-10 rounded overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                                        <ProductVisual imageUrl={item.imageUrl} name={item.productName} />
                                      </div>
                                      <span className="font-semibold text-[#0B192C] dark:text-white">
                                        {item.productName}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-3 pr-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                                    {item.barcode}
                                  </td>
                                  <td className="py-3 pr-4 text-right font-bold tabular-nums">{item.quantity}</td>
                                  <td className="py-3 pr-4 text-right tabular-nums">
                                    {formatCurrency(item.unitPrice)}
                                  </td>
                                  <td className="py-3 text-right font-bold text-[#0B192C] dark:text-white tabular-nums">
                                    {formatCurrency(item.lineTotal)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <label
                            htmlFor="demo-payment-mode"
                            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                          >
                            {t('demoPaymentLabel')}
                          </label>
                          <select
                            id="demo-payment-mode"
                            value={paymentMode}
                            onChange={(e) => setPaymentMode(e.target.value)}
                            className="px-3 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A] text-slate-900 dark:text-white"
                          >
                            <option value="Demo Cashless">Demo Cashless</option>
                            <option value="Demo Card">Demo Card</option>
                            <option value="Demo UPI">Demo UPI</option>
                            <option value="Demo Cash">Demo Cash</option>
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={actionBusy || selectedSession.status === 'verified'}
                            onClick={() => void handleVerifySession()}
                            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B192C] dark:text-slate-100 bg-slate-100 dark:bg-[#16263D] hover:bg-slate-200 dark:hover:bg-[#1E3352] border border-slate-200 dark:border-slate-700 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap"
                          >
                            <ClipboardCheck className="w-4 h-4 text-blue-700 dark:text-sky-400" />
                            {selectedSession.status === 'verified'
                              ? t('sessionVerifiedBtn')
                              : t('markSessionCheckedBtn')}
                          </button>

                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleCompleteCheckout()}
                            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {t('generateDemoBillBtn')}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: ALL TROLLEYS */}
        {tab === 'trolleys' && (
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
            <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('allStoreTrolleys')}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 pr-4">{t('thTrolleyNumber')}</th>
                    <th className="py-2.5 pr-4">{t('thQrPayload')}</th>
                    <th className="py-2.5 pr-4">{t('thStatus')}</th>
                    <th className="py-2.5 pr-4">{t('thConnectedCustomer')}</th>
                    <th className="py-2.5 pr-4 text-right">{t('thItems')}</th>
                    <th className="py-2.5 text-right">{t('thAction')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredTrolleys.map((tItem) => (
                    <tr key={tItem.id} className="hover:bg-slate-50 dark:hover:bg-[#13233A]">
                      <td className="py-3 pr-4 font-mono font-bold text-[#0B192C] dark:text-white">
                        {tItem.trolleyNumber}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {tItem.qrPayload}
                      </td>
                      <td className="py-3 pr-4 capitalize font-semibold text-xs">
                        <span
                          className={
                            tItem.status === 'available'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : tItem.status === 'billing'
                                ? 'text-blue-700 dark:text-sky-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {tStatus(tItem.status)}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-slate-700 dark:text-slate-300">
                        {tItem.customerName ? `${tItem.customerName} (${tItem.customerCode})` : '—'}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums font-medium">{tItem.itemCount ?? 0}</td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          disabled={!tItem.activeSessionId}
                          onClick={() =>
                            void openTrolleyByCode(tItem.trolleyNumber).catch((err) =>
                              setError(err instanceof Error ? err.message : 'Unable to open trolley.'),
                            )
                          }
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0B192C] dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 rounded-md"
                        >
                          {t('openCart')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: COMPLETED BILLS */}
        {tab === 'completed' && (
          <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('completedBillingHistory')}</h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-initial min-w-[190px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={billSearch}
                    onChange={(e) => setBillSearch(e.target.value)}
                    placeholder={t('searchBillsPlaceholder')}
                    aria-label={t('searchBillsPlaceholder')}
                    className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A] text-slate-900 dark:text-white"
                  />
                </div>
                <select
                  value={counterFilter}
                  onChange={(e) => setCounterFilter(e.target.value)}
                  aria-label={t('allCountersFilter')}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A]"
                >
                  <option value="ALL">{t('allCountersFilter')}</option>
                  {billCounters.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={paymentFilter}
                  onChange={(e) => setPaymentFilter(e.target.value)}
                  aria-label={t('allPaymentsFilter')}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A]"
                >
                  <option value="ALL">{t('allPaymentsFilter')}</option>
                  {billPayments.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={filteredCompletedBills.length === 0}
                  onClick={handleExportCompletedCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B192C] dark:text-white bg-slate-100 dark:bg-[#16263D] hover:bg-slate-200 dark:hover:bg-[#1E3352] border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t('exportCsvBtn')}
                </button>
              </div>
            </div>

            {completedBills.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">{t('noCompletedBillsYet')}</p>
            ) : filteredCompletedBills.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">{t('noMatchingBills')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 pr-4">{t('thBillNumber')}</th>
                      <th className="py-2.5 pr-4">{t('thTokenNo')}</th>
                      <th className="py-2.5 pr-4">{t('thTrolley')}</th>
                      <th className="py-2.5 pr-4">{t('thCustomer')}</th>
                      <th className="py-2.5 pr-4">{t('thCounterStaff')}</th>
                      <th className="py-2.5 pr-4">{t('thDate')}</th>
                      <th className="py-2.5 pr-4 text-right">{t('thAmount')}</th>
                      <th className="py-2.5 text-right">{t('thAction')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCompletedBills.map((bill) => (
                      <tr key={bill.id} className="hover:bg-slate-50 dark:hover:bg-[#13233A]">
                        <td className="py-3 pr-4 font-mono font-semibold text-[#0B192C] dark:text-white">
                          {bill.billNumber}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs font-bold text-blue-700 dark:text-sky-400">
                          {bill.tokenNumber ?? '—'}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs">{bill.trolleyNumber}</td>
                        <td className="py-3 pr-4">
                          {bill.customerName}{' '}
                          <span className="text-xs text-slate-400">({bill.customerCode})</span>
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300">
                          {bill.counterNumber} · {bill.shopkeeperName}
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-500 dark:text-slate-400">
                          {new Date(bill.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 pr-4 text-right font-bold text-blue-700 dark:text-sky-400 tabular-nums">
                          {formatCurrency(bill.totalAmount)}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setReceiptModalBill(bill)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0B192C] dark:text-white bg-slate-100 dark:bg-[#16263D] hover:bg-slate-200 dark:hover:bg-[#1E3352] border border-slate-200 dark:border-slate-700 rounded-md whitespace-nowrap"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            {t('viewReceiptBtn')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {scannerOpen && (
        <CameraScannerModal
          mode="trolley"
          title={t('scannerModalTrolleyTitle')}
          subtitle={t('selectOrScanTrolleyDesc')}
          quickSamples={trolleys
            .filter((tItem) => tItem.status !== 'available')
            .slice(0, 4)
            .map((tItem) => ({ label: tItem.trolleyNumber, code: tItem.qrPayload }))}
          onDetected={openTrolleyByCode}
          onClose={() => setScannerOpen(false)}
        />
      )}

      {receiptModalBill && <BillReceiptModal bill={receiptModalBill} onClose={() => setReceiptModalBill(null)} />}
    </div>
  );
};
