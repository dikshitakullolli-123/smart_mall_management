import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Download,
  Edit3,
  LayoutDashboard,
  LogOut,
  Package,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Store,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { api, getAuthToken } from '../services/api.ts';
import { connectMallRealtime } from '../services/realtime.ts';
import { billsToCsv, filterBills, formatCompactCurrency, formatCurrency } from '../shared/cartLogic.ts';
import type {
  ActivityLog,
  AuthUser,
  BillRecord,
  CounterLiveBoardEntry,
  ManagerDashboardMetrics,
  Product,
  SalesReportData,
  Trolley,
} from '../shared/types.ts';
import { BillReceiptModal } from './BillReceiptModal.tsx';
import { LiveCounterTokenBoard } from './LiveCounterTokenBoard.tsx';
import { PreferencesControls, usePreferences } from './PreferencesContext.tsx';
import { ProductVisual } from './ProductVisual.tsx';
import { QrCodeGraphic } from './QrCodeGraphic.tsx';
import { ShopkeeperDashboard } from './ShopkeeperDashboard.tsx';

export type ManagerTab = 'overview' | 'inventory' | 'shopkeepers' | 'reports' | 'counter';
type ReportRange = 'daily' | 'weekly' | 'monthly';

interface ManagerDashboardProps {
  user: AuthUser;
  onLogout: () => void;
  initialTab?: ManagerTab;
}

export const ManagerDashboard: React.FC<ManagerDashboardProps> = ({
  user,
  onLogout,
  initialTab = 'overview',
}) => {
  const { t, tStatus, tCategory } = usePreferences();

  const [tab, setTab] = useState<ManagerTab>(initialTab);
  const [reportBillSearch, setReportBillSearch] = useState('');
  const [reportCounterFilter, setReportCounterFilter] = useState('ALL');
  const [reportPaymentFilter, setReportPaymentFilter] = useState('ALL');
  const [selectedBillModal, setSelectedBillModal] = useState<BillRecord | null>(null);
  const [metrics, setMetrics] = useState<ManagerDashboardMetrics | null>(null);
  const [counterBoard, setCounterBoard] = useState<CounterLiveBoardEntry[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [trolleys, setTrolleys] = useState<Trolley[]>([]);
  const [shopkeepers, setShopkeepers] = useState<AuthUser[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [reports, setReports] = useState<SalesReportData | null>(null);
  const [reportRange, setReportRange] = useState<ReportRange>('daily');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Inventory form state
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [prodCode, setProdCode] = useState('');
  const [prodBarcode, setProdBarcode] = useState('');
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState('Pantry');
  const [prodPrice, setProdPrice] = useState('');
  const [prodStock, setProdStock] = useState('');
  const [prodThreshold, setProdThreshold] = useState('10');
  const [prodImage, setProdImage] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);
  const [productSearch, setProductSearch] = useState('');

  // Trolley creation
  const [newTrolleyCode, setNewTrolleyCode] = useState('');

  // Shopkeeper form state
  const [showShopkeeperForm, setShowShopkeeperForm] = useState(false);
  const [editingShopkeeper, setEditingShopkeeper] = useState<AuthUser | null>(null);
  const [skName, setSkName] = useState('');
  const [skEmail, setSkEmail] = useState('');
  const [skMobile, setSkMobile] = useState('');
  const [skPassword, setSkPassword] = useState('');
  const [skCounter, setSkCounter] = useState('Counter 01');
  const [skActive, setSkActive] = useState(true);
  const [savingShopkeeper, setSavingShopkeeper] = useState(false);

  const loadAll = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [dashRes, prodRes, trolRes, skRes, repRes] = await Promise.all([
        api.manager.getDashboard(),
        api.shared.listProducts(),
        api.shared.listTrolleys(),
        api.manager.listShopkeepers(),
        api.manager.getReports(),
      ]);
      setMetrics(dashRes.metrics);
      setCounterBoard(dashRes.counterBoard ?? []);
      setProducts(prodRes.products);
      setTrolleys(trolRes.trolleys);
      setShopkeepers(skRes.shopkeepers);
      setActivityLogs(skRes.activityLogs);
      setReports(repRes.reports);
    } catch (err) {
      if (!quiet) setError(err instanceof Error ? err.message : 'Unable to load manager data.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void loadAll(false);
    const token = getAuthToken();
    if (!token) return;
    return connectMallRealtime(token, {
      onEvent: (event) => {
        if (event.type === 'sync:cart' || event.type === 'sync:counter') {
          setCounterBoard(event.payload.counterBoard);
        }
        void loadAll(true);
      },
      onReconnect: () => {
        void loadAll(true);
      },
    });
  }, [loadAll]);

  const openNewProductForm = () => {
    setEditingProduct(null);
    setProdCode('');
    setProdBarcode('');
    setProdName('');
    setProdCategory('Pantry');
    setProdPrice('');
    setProdStock('');
    setProdThreshold('10');
    setProdImage('');
    setShowProductForm(true);
  };

  const openEditProductForm = (p: Product) => {
    setEditingProduct(p);
    setProdCode(p.productCode);
    setProdBarcode(p.barcode);
    setProdName(p.name);
    setProdCategory(p.category);
    setProdPrice(String(p.price));
    setProdStock(String(p.stock));
    setProdThreshold(String(p.lowStockThreshold));
    setProdImage(p.imageUrl);
    setShowProductForm(true);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_800_000) {
      setError('Image file must be under 1.8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProdImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingProduct(true);
    try {
      if (editingProduct) {
        await api.manager.updateProduct(editingProduct.id, {
          productCode: prodCode,
          barcode: prodBarcode,
          name: prodName,
          category: prodCategory,
          price: Number(prodPrice),
          stock: Number(prodStock),
          lowStockThreshold: Number(prodThreshold),
          imageUrl: prodImage,
        });
        setNotice(`Updated "${prodName}". Live prices synced to customer & shopkeeper apps.`);
      } else {
        await api.manager.createProduct({
          productCode: prodCode || undefined,
          barcode: prodBarcode,
          name: prodName,
          category: prodCategory,
          price: Number(prodPrice),
          stock: Number(prodStock),
          lowStockThreshold: Number(prodThreshold),
          imageUrl: prodImage,
        });
        setNotice(`Added "${prodName}" to live inventory.`);
      }
      setShowProductForm(false);
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (p: Product) => {
    setError(null);
    try {
      await api.manager.deleteProduct(p.id);
      setNotice(`Deleted "${p.name}" from inventory.`);
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete product.');
    }
  };

  const openNewShopkeeperForm = () => {
    setEditingShopkeeper(null);
    setSkName('');
    setSkEmail('');
    setSkMobile('');
    setSkPassword('');
    setSkCounter('Counter 01');
    setSkActive(true);
    setShowShopkeeperForm(true);
  };

  const openEditShopkeeperForm = (sk: AuthUser) => {
    setEditingShopkeeper(sk);
    setSkName(sk.name);
    setSkEmail(sk.email);
    setSkMobile(sk.mobile);
    setSkPassword('');
    setSkCounter(sk.counterNumber ?? 'Counter 01');
    setSkActive(sk.isActive);
    setShowShopkeeperForm(true);
  };

  const handleSaveShopkeeper = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingShopkeeper(true);
    try {
      if (editingShopkeeper) {
        await api.manager.updateShopkeeper(editingShopkeeper.id, {
          name: skName,
          email: skEmail,
          mobile: skMobile,
          counterNumber: skCounter,
          isActive: skActive,
        });
        setNotice(`Updated shopkeeper ${skName}.`);
      } else {
        await api.manager.createShopkeeper({
          name: skName,
          email: skEmail,
          mobile: skMobile,
          password: skPassword,
          counterNumber: skCounter,
        });
        setNotice(`Created shopkeeper account for ${skName} (${skCounter}).`);
      }
      setShowShopkeeperForm(false);
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save shopkeeper.');
    } finally {
      setSavingShopkeeper(false);
    }
  };

  const handleToggleShopkeeperActive = async (sk: AuthUser) => {
    setError(null);
    try {
      await api.manager.updateShopkeeper(sk.id, {
        name: sk.name,
        email: sk.email,
        mobile: sk.mobile,
        counterNumber: sk.counterNumber ?? 'Counter 01',
        isActive: !sk.isActive,
      });
      setNotice(`${sk.name} is now ${!sk.isActive ? 'active' : 'deactivated'}.`);
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update shopkeeper status.');
    }
  };

  const handleAddTrolley = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.manager.createTrolley(newTrolleyCode.trim() || undefined);
      setTrolleys(res.trolleys);
      setNewTrolleyCode('');
      setNotice('New trolley registered with unique QR code.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create trolley.');
    }
  };

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.productCode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    );
  }, [products, productSearch]);

  const activeChartSeries = useMemo(() => {
    if (!reports) return [];
    if (reportRange === 'daily') return reports.dailySales;
    if (reportRange === 'weekly') return reports.weeklySales;
    return reports.monthlySales;
  }, [reports, reportRange]);

  const maxChartRevenue = useMemo(
    () => Math.max(10, ...activeChartSeries.map((d) => d.revenue)),
    [activeChartSeries],
  );

  const reportCounters = useMemo(
    () =>
      Array.from(new Set((reports?.billingHistory ?? []).map((b) => b.counterNumber))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [reports],
  );

  const reportPayments = useMemo(
    () =>
      Array.from(new Set((reports?.billingHistory ?? []).map((b) => b.paymentMode))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [reports],
  );

  const filteredReportBills = useMemo(
    () =>
      filterBills(reports?.billingHistory ?? [], reportBillSearch, reportCounterFilter, reportPaymentFilter),
    [reports, reportBillSearch, reportCounterFilter, reportPaymentFilter],
  );

  const handleExportReportCsv = () => {
    const csv = billsToCsv(filteredReportBills);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartmall-billing-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const navItems: Array<{ id: ManagerTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: t('navDashboard'), icon: LayoutDashboard },
    { id: 'inventory', label: t('navInventory'), icon: Package },
    { id: 'shopkeepers', label: t('navShopkeepers'), icon: Users },
    { id: 'reports', label: t('navReports'), icon: BarChart3 },
    { id: 'counter', label: t('navCounterBilling'), icon: Store },
  ];

  const activeTabLabel = navItems.find((n) => n.id === tab)?.label ?? tab;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#07111E] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row transition-colors duration-200">
      {/* Navy Sidebar */}
      <aside className="lg:w-64 bg-[#0B192C] text-white shrink-0 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800">
        <div className="p-5 space-y-6">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/aistudio/file_00000000449c82119cebf32a736fd622_eb1080c8.png"
              alt="SMART MALL icon"
              className="w-9 h-9 rounded-lg object-contain bg-white p-0.5 shrink-0"
            />
            <div>
              <span className="text-lg font-extrabold tracking-tight block leading-tight">SMART MALL</span>
              <p className="text-xs text-slate-400">{t('managerAdmin')}</p>
            </div>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    tab === item.id
                      ? 'bg-blue-700 text-white font-semibold shadow-xs'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-5 border-t border-slate-800 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-white">{user.name}</p>
            <p className="text-slate-400 font-mono">{user.userCode}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/10 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t('logout')}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white dark:bg-[#0B192C] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500 dark:text-slate-400 hidden sm:inline truncate">{t('managerConsole')}</span>
            <span className="text-slate-400 hidden sm:inline">/</span>
            <span className="font-semibold text-[#0B192C] dark:text-white truncate">{activeTabLabel}</span>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PreferencesControls variant="auto" compact />
            <button
              type="button"
              onClick={() => void loadAll(true)}
              aria-label="Refresh manager dashboard"
              className="p-2 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label={t('logout')}
              title={t('logout')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('logout')}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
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

          {/* TAB 1: OVERVIEW DASHBOARD */}
          {tab === 'overview' && (
            <div className="space-y-6">
              {loading || !metrics ? (
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div key={n} className="h-24 bg-slate-200 dark:bg-[#0F1C2E] rounded-2xl animate-pulse" />
                  ))}
                </div>
              ) : (
                <>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t('totalProductsKpi')}</p>
                      <p className="text-2xl font-extrabold text-[#0B192C] dark:text-white tabular-nums mt-1">
                        {metrics.totalProducts}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {t('totalUnitsAisles', { count: metrics.totalStockUnits })}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t('totalSalesKpi')}</p>
                      <p className="text-2xl font-extrabold text-blue-700 dark:text-sky-400 tabular-nums mt-1">
                        {formatCurrency(metrics.totalSales)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {t('completedBillsCount', { count: metrics.totalBills })}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t('activeTrolleysKpi')}</p>
                      <p className="text-2xl font-extrabold text-[#0B192C] dark:text-white tabular-nums mt-1">
                        {metrics.activeTrolleys} / {metrics.totalTrolleys}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('realTimeTrolleyUsage')}</p>
                    </div>
                    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t('totalCustomersKpi')}</p>
                      <p className="text-2xl font-extrabold text-[#0B192C] dark:text-white tabular-nums mt-1">
                        {metrics.totalCustomers}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t('totalShopkeepersKpi')}</p>
                      <p className="text-2xl font-extrabold text-[#0B192C] dark:text-white tabular-nums mt-1">
                        {metrics.totalShopkeepers}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {t('activeOnCounters', { count: metrics.activeShopkeepers })}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t('lowStockAlertsKpi')}</p>
                      <p
                        className={`text-2xl font-extrabold tabular-nums mt-1 ${
                          metrics.lowStockProducts.length > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {metrics.lowStockProducts.length}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('itemsBelowThreshold')}</p>
                    </div>
                  </div>

                  {/* Live Counter Token Board */}
                  <LiveCounterTokenBoard counters={counterBoard} />

                  {/* Low-Stock Alert Table */}
                  <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-2.5">
                        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                        <h2 className="text-base font-bold text-[#0B192C] dark:text-white">{t('lowStockAlertsKpi')}</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('inventory')}
                        className="text-xs font-semibold text-blue-700 dark:text-sky-400 hover:underline"
                      >
                        {t('manageInventory')}
                      </button>
                    </div>

                    {metrics.lowStockProducts.length === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400">{t('allAdequatelyStocked')}</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                          <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                            <tr>
                              <th className="py-2 pr-4">{t('thProduct')}</th>
                              <th className="py-2 pr-4">{t('thBarcode')}</th>
                              <th className="py-2 pr-4 text-right">{t('thStock')}</th>
                              <th className="py-2 pr-4 text-right">{t('thThreshold')}</th>
                              <th className="py-2 text-right">{t('thAction')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {metrics.lowStockProducts.map((p) => (
                              <tr key={p.id}>
                                <td className="py-2.5 pr-4 font-semibold text-[#0B192C] dark:text-white">{p.name}</td>
                                <td className="py-2.5 pr-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                                  {p.barcode}
                                </td>
                                <td className="py-2.5 pr-4 text-right font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                                  {p.stock}
                                </td>
                                <td className="py-2.5 pr-4 text-right tabular-nums text-slate-500 dark:text-slate-400">
                                  {p.lowStockThreshold}
                                </td>
                                <td className="py-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTab('inventory');
                                      openEditProductForm(p);
                                    }}
                                    className="px-3 py-1 text-xs font-semibold text-blue-700 dark:text-sky-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded"
                                  >
                                    {t('restockBtn')}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>

                  {/* Trolley QR Registry */}
                  <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h2 className="text-base font-bold text-[#0B192C] dark:text-white">
                          {t('trolleyRegistryTitle')}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{t('registerTrolleysDesc')}</p>
                      </div>
                      <form onSubmit={handleAddTrolley} className="flex gap-2">
                        <input
                          type="text"
                          value={newTrolleyCode}
                          onChange={(e) => setNewTrolleyCode(e.target.value)}
                          placeholder={t('newTrolleyPlaceholder')}
                          aria-label="New trolley number"
                          className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg whitespace-nowrap"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          {t('addTrolleyBtn')}
                        </button>
                      </form>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                      {trolleys.map((tItem) => (
                        <div
                          key={tItem.id}
                          className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13233A] rounded-xl p-3 flex flex-col items-center gap-2"
                        >
                          <QrCodeGraphic value={tItem.qrPayload} size={90} />
                          <span className="font-mono text-xs font-bold text-[#0B192C] dark:text-white">
                            {tItem.trolleyNumber}
                          </span>
                          <span className="text-[11px] capitalize text-slate-500 dark:text-slate-400">
                            {tStatus(tItem.status)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              )}
            </div>
          )}

          {/* TAB 2: INVENTORY MANAGEMENT */}
          {tab === 'inventory' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('inventoryManagementTitle')}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t('inventoryManagementDesc')}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder={t('filterProductsPlaceholder')}
                        aria-label="Filter inventory products"
                        className="pl-9 pr-3 py-2 text-sm border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A] text-slate-900 dark:text-white"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={openNewProductForm}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      {t('addNewProductBtn')}
                    </button>
                  </div>
                </div>

                {showProductForm && (
                  <form
                    onSubmit={handleSaveProduct}
                    className="p-5 rounded-xl bg-slate-50 dark:bg-[#13233A] border border-slate-200 dark:border-slate-700 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-[#0B192C] dark:text-white">
                        {editingProduct
                          ? t('editProductHeading', { code: editingProduct.productCode })
                          : t('addNewProductBtn')}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowProductForm(false)}
                        className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      >
                        {t('cancel')}
                      </button>
                    </div>

                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="space-y-1">
                        <label
                          htmlFor="prod-name"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('productNameLabel')}
                        </label>
                        <input
                          id="prod-name"
                          type="text"
                          required
                          value={prodName}
                          onChange={(e) => setProdName(e.target.value)}
                          placeholder="e.g. Organic Almond Butter"
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="prod-id"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('productIdLabel')}
                        </label>
                        <input
                          id="prod-id"
                          type="text"
                          value={prodCode}
                          onChange={(e) => setProdCode(e.target.value)}
                          placeholder="Auto (e.g. PRD-1011)"
                          className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="prod-barcode"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('barcodeNumberLabel')}
                        </label>
                        <input
                          id="prod-barcode"
                          type="text"
                          required
                          value={prodBarcode}
                          onChange={(e) => setProdBarcode(e.target.value)}
                          placeholder="e.g. 8901058861001"
                          className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="prod-category"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('categoryLabel')}
                        </label>
                        <input
                          id="prod-category"
                          type="text"
                          required
                          value={prodCategory}
                          onChange={(e) => setProdCategory(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="prod-price"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('priceInrLabel')}
                        </label>
                        <input
                          id="prod-price"
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          value={prodPrice}
                          onChange={(e) => setProdPrice(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="prod-stock"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('availableStockLabel')}
                        </label>
                        <input
                          id="prod-stock"
                          type="number"
                          min="0"
                          required
                          value={prodStock}
                          onChange={(e) => setProdStock(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="prod-threshold"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          {t('lowStockAlertAtLabel')}
                        </label>
                        <input
                          id="prod-threshold"
                          type="number"
                          min="1"
                          required
                          value={prodThreshold}
                          onChange={(e) => setProdThreshold(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="space-y-1">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {t('productImageLabel')}
                        </span>
                        <label className="inline-flex items-center justify-center gap-2 w-full px-3 py-2 text-xs font-semibold text-[#0B192C] dark:text-white bg-white dark:bg-[#0B192C] border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-[#16263D]">
                          <Upload className="w-3.5 h-3.5" />
                          {t('uploadPhotoBtn')}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleImageUpload}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="flex justify-end gap-3">
                      <button
                        type="submit"
                        disabled={savingProduct}
                        className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg"
                      >
                        {savingProduct
                          ? t('saving')
                          : editingProduct
                            ? t('saveProductUpdatesBtn')
                            : t('createProductBtn')}
                      </button>
                    </div>
                  </form>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 pr-4">{t('thProduct')}</th>
                        <th className="py-2.5 pr-4">{t('thProductId')}</th>
                        <th className="py-2.5 pr-4">{t('thBarcode')}</th>
                        <th className="py-2.5 pr-4">{t('thCategory')}</th>
                        <th className="py-2.5 pr-4 text-right">{t('thPrice')}</th>
                        <th className="py-2.5 pr-4 text-right">{t('thStock')}</th>
                        <th className="py-2.5 pr-4">{t('thStatus')}</th>
                        <th className="py-2.5 text-right">{t('thActions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredProducts.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-[#13233A]">
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                                <ProductVisual imageUrl={p.imageUrl} name={p.name} />
                              </div>
                              <span className="font-semibold text-[#0B192C] dark:text-white">{p.name}</span>
                            </div>
                          </td>
                          <td className="py-3 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                            {p.productCode}
                          </td>
                          <td className="py-3 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                            {p.barcode}
                          </td>
                          <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">{tCategory(p.category)}</td>
                          <td className="py-3 pr-4 text-right font-bold tabular-nums">{formatCurrency(p.price)}</td>
                          <td className="py-3 pr-4 text-right font-bold tabular-nums">{p.stock}</td>
                          <td className="py-3 pr-4 text-xs font-semibold">
                            <span
                              className={
                                p.stockStatus === 'out_of_stock'
                                  ? 'text-red-600 dark:text-red-400'
                                  : p.stockStatus === 'low_stock'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {tStatus(p.stockStatus)}
                            </span>
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Edit ${p.name}`}
                                onClick={() => openEditProductForm(p)}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-sky-400 rounded hover:bg-blue-50 dark:hover:bg-blue-950/50"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${p.name}`}
                                onClick={() => void handleDeleteProduct(p)}
                                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded hover:bg-red-50 dark:hover:bg-red-950/50"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: SHOPKEEPER MANAGEMENT */}
          {tab === 'shopkeepers' && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('shopkeepersTitle')}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t('shopkeepersDesc')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={openNewShopkeeperForm}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-xl whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    {t('createShopkeeperBtn')}
                  </button>
                </div>

                {showShopkeeperForm && (
                  <form
                    onSubmit={handleSaveShopkeeper}
                    className="p-5 rounded-xl bg-slate-50 dark:bg-[#13233A] border border-slate-200 dark:border-slate-700 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-[#0B192C] dark:text-white">
                        {editingShopkeeper ? `${t('edit')} ${editingShopkeeper.name}` : t('newShopkeeperAccount')}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowShopkeeperForm(false)}
                        className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      >
                        {t('cancel')}
                      </button>
                    </div>

                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div className="space-y-1">
                        <label htmlFor="sk-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {t('fullName')}
                        </label>
                        <input
                          id="sk-name"
                          type="text"
                          required
                          value={skName}
                          onChange={(e) => setSkName(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="sk-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {t('emailAddress')}
                        </label>
                        <input
                          id="sk-email"
                          type="email"
                          required
                          value={skEmail}
                          onChange={(e) => setSkEmail(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="sk-mobile" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {t('mobileNumber')}
                        </label>
                        <input
                          id="sk-mobile"
                          type="tel"
                          required
                          value={skMobile}
                          onChange={(e) => setSkMobile(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="sk-counter" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {t('assignedCounterLabel')}
                        </label>
                        <select
                          id="sk-counter"
                          value={skCounter}
                          onChange={(e) => setSkCounter(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          <option value="Counter 01">Counter 01</option>
                          <option value="Counter 02">Counter 02</option>
                          <option value="Counter 03">Counter 03</option>
                          <option value="Express Counter">Express Counter</option>
                        </select>
                      </div>
                      {!editingShopkeeper && (
                        <div className="space-y-1">
                          <label htmlFor="sk-pass" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            {t('initialPasswordLabel')}
                          </label>
                          <input
                            id="sk-pass"
                            type="password"
                            required
                            value={skPassword}
                            onChange={(e) => setSkPassword(e.target.value)}
                            placeholder={t('min6Chars')}
                            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B192C] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingShopkeeper}
                        className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg"
                      >
                        {savingShopkeeper ? t('saving') : editingShopkeeper ? t('saveChangesBtn') : t('createShopkeeperBtn')}
                      </button>
                    </div>
                  </form>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 pr-4">{t('thStaffId')}</th>
                        <th className="py-2.5 pr-4">{t('thName')}</th>
                        <th className="py-2.5 pr-4">{t('thEmailMobile')}</th>
                        <th className="py-2.5 pr-4">{t('thCounter')}</th>
                        <th className="py-2.5 pr-4">{t('thStatus')}</th>
                        <th className="py-2.5 text-right">{t('thActions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {shopkeepers.map((sk) => (
                        <tr key={sk.id} className="hover:bg-slate-50 dark:hover:bg-[#13233A]">
                          <td className="py-3 pr-4 font-mono text-xs font-semibold text-[#0B192C] dark:text-white">
                            {sk.userCode}
                          </td>
                          <td className="py-3 pr-4 font-semibold text-[#0B192C] dark:text-white">{sk.name}</td>
                          <td className="py-3 pr-4 text-xs text-slate-600 dark:text-slate-300">
                            <div>{sk.email}</div>
                            <div>{sk.mobile}</div>
                          </td>
                          <td className="py-3 pr-4 font-medium text-blue-800 dark:text-sky-400">
                            {sk.counterNumber ?? 'Unassigned'}
                          </td>
                          <td className="py-3 pr-4 text-xs font-semibold">
                            <span
                              className={
                                sk.isActive
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {sk.isActive ? t('statusActive') : t('statusDeactivated')}
                            </span>
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditShopkeeperForm(sk)}
                                className="px-2.5 py-1 text-xs font-semibold text-[#0B192C] dark:text-slate-100 bg-slate-100 dark:bg-[#16263D] hover:bg-slate-200 dark:hover:bg-[#1E3352] rounded"
                              >
                                {t('edit')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleShopkeeperActive(sk)}
                                className={`px-2.5 py-1 text-xs font-semibold rounded ${
                                  sk.isActive
                                    ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60'
                                    : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                }`}
                              >
                                {sk.isActive ? t('deactivateBtn') : t('activateBtn')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Shopkeeper & Store Activity Feed */}
              <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                <h2 className="text-base font-bold text-[#0B192C] dark:text-white">{t('activityLogTitle')}</h2>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                  {activityLogs.map((log) => (
                    <div
                      key={log.id}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#0B192C] dark:text-white">{log.actorName}</span>{' '}
                        <span className="text-slate-400">({log.actorRole})</span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                        <span className="font-semibold text-blue-700 dark:text-sky-400">{log.action}</span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-slate-600 dark:text-slate-300">{log.details}</span>
                      </div>
                      <span className="text-slate-400 font-mono shrink-0">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: REPORTS & ANALYTICS */}
          {tab === 'reports' && reports && (
            <div className="space-y-6">
              {/* Top Billing Report KPIs */}
              <div className="grid sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t('totalSalesKpi')}</p>
                  <p className="text-2xl font-extrabold text-blue-700 dark:text-sky-400 tabular-nums mt-1">
                    {formatCurrency(metrics?.totalSales ?? 0)}
                  </p>
                </div>
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t('completedBillsKpi')}</p>
                  <p className="text-2xl font-extrabold text-[#0B192C] dark:text-white tabular-nums mt-1">
                    {reports.billingHistory.length}
                  </p>
                </div>
                <div className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t('averageBillValueKpi')}</p>
                  <p className="text-2xl font-extrabold text-[#0B192C] dark:text-white tabular-nums mt-1">
                    {formatCurrency(reports.averageBillValue)}
                  </p>
                </div>
              </div>

              {/* Sales Chart */}
              <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#0B192C] dark:text-white">{t('salesPerformanceTitle')}</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t('salesPerformanceDesc')}</p>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#13233A] rounded-lg w-fit border border-slate-200/70 dark:border-slate-700">
                    {(
                      [
                        { id: 'daily', label: t('rangeDaily') },
                        { id: 'weekly', label: t('rangeWeekly') },
                        { id: 'monthly', label: t('rangeMonthly') },
                      ] as Array<{ id: ReportRange; label: string }>
                    ).map((range) => (
                      <button
                        key={range.id}
                        type="button"
                        onClick={() => setReportRange(range.id)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                          reportRange === range.id
                            ? 'bg-white dark:bg-blue-600 text-[#0B192C] dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {range.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className={`grid gap-1.5 sm:gap-3 items-end h-44 sm:h-48 pt-4 border-b border-slate-200 dark:border-slate-800 pb-2 ${
                    activeChartSeries.length === 4
                      ? 'grid-cols-4'
                      : activeChartSeries.length === 6
                        ? 'grid-cols-6'
                        : 'grid-cols-7'
                  }`}
                >
                  {activeChartSeries.map((pt) => {
                    const heightPct = Math.max(6, Math.round((pt.revenue / maxChartRevenue) * 100));
                    return (
                      <div key={pt.label} className="flex flex-col items-center justify-end h-full gap-1.5 min-w-0">
                        <span className="text-[10px] sm:text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums truncate max-w-full">
                          {formatCompactCurrency(pt.revenue)}
                        </span>
                        <div className="w-full max-w-[36px] sm:max-w-[40px] flex-1 flex items-end">
                          <div
                            style={{ height: `${heightPct}%` }}
                            className="w-full rounded-t-md bg-blue-700 dark:bg-sky-500 transition-all"
                          />
                        </div>
                        <span className="text-[10px] sm:text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-full">
                          {pt.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Counter-Wise & Payment Mode Summaries */}
              <div className="grid lg:grid-cols-2 gap-6">
                <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                  <h2 className="text-base font-bold text-[#0B192C] dark:text-white">{t('counterBreakdownTitle')}</h2>
                  <div className="space-y-3">
                    {reports.counterBreakdown.map((cRow) => (
                      <div
                        key={cRow.counterNumber}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#13233A] border border-slate-200 dark:border-slate-800"
                      >
                        <div>
                          <p className="text-sm font-bold text-[#0B192C] dark:text-white">{cRow.counterNumber}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {t('billsCountLabel', { count: cRow.bills })}
                          </p>
                        </div>
                        <span className="text-sm font-extrabold text-blue-700 dark:text-sky-400 tabular-nums">
                          {formatCurrency(cRow.revenue)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                  <h2 className="text-base font-bold text-[#0B192C] dark:text-white">{t('paymentBreakdownTitle')}</h2>
                  <div className="space-y-3">
                    {reports.paymentBreakdown.map((pRow) => (
                      <div
                        key={pRow.paymentMode}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#13233A] border border-slate-200 dark:border-slate-800"
                      >
                        <div>
                          <p className="text-sm font-bold text-[#0B192C] dark:text-white">{pRow.paymentMode}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {t('billsCountLabel', { count: pRow.bills })}
                          </p>
                        </div>
                        <span className="text-sm font-extrabold text-blue-700 dark:text-sky-400 tabular-nums">
                          {formatCurrency(pRow.revenue)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* Product-Wise Sales */}
              <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                <h2 className="text-base font-bold text-[#0B192C] dark:text-white">{t('productWiseSalesTitle')}</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 pr-4">{t('thProductCode')}</th>
                        <th className="py-2 pr-4">{t('thProductName')}</th>
                        <th className="py-2 pr-4">{t('thCategory')}</th>
                        <th className="py-2 pr-4 text-right">{t('thUnitsSold')}</th>
                        <th className="py-2 text-right">{t('thRevenue')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {reports.productWiseSales.map((row) => (
                        <tr key={row.productCode}>
                          <td className="py-2.5 pr-4 font-mono text-xs text-slate-500 dark:text-slate-400">
                            {row.productCode}
                          </td>
                          <td className="py-2.5 pr-4 font-semibold text-[#0B192C] dark:text-white">
                            {row.productName}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300">{tCategory(row.category)}</td>
                          <td className="py-2.5 pr-4 text-right tabular-nums font-medium">{row.unitsSold}</td>
                          <td className="py-2.5 text-right tabular-nums font-bold text-blue-700 dark:text-sky-400">
                            {formatCurrency(row.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Billing History (Searchable + Filterable + CSV + Receipt Modal) */}
              <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <h2 className="text-base font-bold text-[#0B192C] dark:text-white">{t('billingHistoryTitle')}</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 sm:flex-initial min-w-[190px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={reportBillSearch}
                        onChange={(e) => setReportBillSearch(e.target.value)}
                        placeholder={t('searchBillsPlaceholder')}
                        aria-label={t('searchBillsPlaceholder')}
                        className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A] text-slate-900 dark:text-white"
                      />
                    </div>
                    <select
                      value={reportCounterFilter}
                      onChange={(e) => setReportCounterFilter(e.target.value)}
                      aria-label={t('allCountersFilter')}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A]"
                    >
                      <option value="ALL">{t('allCountersFilter')}</option>
                      {reportCounters.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      value={reportPaymentFilter}
                      onChange={(e) => setReportPaymentFilter(e.target.value)}
                      aria-label={t('allPaymentsFilter')}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-[#13233A]"
                    >
                      <option value="ALL">{t('allPaymentsFilter')}</option>
                      {reportPayments.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={filteredReportBills.length === 0}
                      onClick={handleExportReportCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B192C] dark:text-white bg-slate-100 dark:bg-[#16263D] hover:bg-slate-200 dark:hover:bg-[#1E3352] border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-40 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {t('exportCsvBtn')}
                    </button>
                  </div>
                </div>

                {filteredReportBills.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">{t('noMatchingBills')}</p>
                ) : (
                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 pr-3">{t('thBillHash')}</th>
                          <th className="py-2 pr-3">{t('thTokenNo')}</th>
                          <th className="py-2 pr-3">{t('thTrolley')}</th>
                          <th className="py-2 pr-3">{t('thCustomer')}</th>
                          <th className="py-2 pr-3">{t('thCounter')}</th>
                          <th className="py-2 pr-3 text-right">{t('thTotal')}</th>
                          <th className="py-2 text-right">{t('thAction')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredReportBills.map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-[#13233A]">
                            <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B192C] dark:text-white">
                              {b.billNumber}
                            </td>
                            <td className="py-2.5 pr-3 font-mono font-bold text-blue-700 dark:text-sky-400">
                              {b.tokenNumber ?? '—'}
                            </td>
                            <td className="py-2.5 pr-3 font-mono">{b.trolleyNumber}</td>
                            <td className="py-2.5 pr-3">{b.customerName}</td>
                            <td className="py-2.5 pr-3 text-slate-500 dark:text-slate-400">{b.counterNumber}</td>
                            <td className="py-2.5 pr-3 text-right font-bold tabular-nums text-blue-700 dark:text-sky-400">
                              {formatCurrency(b.totalAmount)}
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => setSelectedBillModal(b)}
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
              </section>

              {/* Shopping History */}
              <section className="bg-white dark:bg-[#0F1C2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
                <h2 className="text-base font-bold text-[#0B192C] dark:text-white">{t('shoppingHistoryTitle')}</h2>
                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 pr-3">{t('thSession')}</th>
                        <th className="py-2 pr-3">{t('thCustomer')}</th>
                        <th className="py-2 pr-3">{t('thTrolley')}</th>
                        <th className="py-2 pr-3">{t('thStatus')}</th>
                        <th className="py-2 text-right">{t('thTotal')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {reports.shoppingHistory.map((s) => (
                        <tr key={s.sessionCode}>
                          <td className="py-2 pr-3 font-mono font-semibold text-[#0B192C] dark:text-white">
                            {s.sessionCode}
                          </td>
                          <td className="py-2 pr-3">{s.customerName}</td>
                          <td className="py-2 pr-3 font-mono">{s.trolleyNumber}</td>
                          <td className="py-2 pr-3 capitalize text-slate-600 dark:text-slate-300">
                            {tStatus(s.status)}
                          </td>
                          <td className="py-2 text-right font-bold tabular-nums">{formatCurrency(s.totalAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 5: MANAGER ADMINISTRATIVE ACCESS TO SHOPKEEPER COUNTER */}
          {tab === 'counter' && <ShopkeeperDashboard user={user} onLogout={onLogout} embedded />}
        </main>
      </div>

      {selectedBillModal && <BillReceiptModal bill={selectedBillModal} onClose={() => setSelectedBillModal(null)} />}
    </div>
  );
};
