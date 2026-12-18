export type UserRole = 'customer' | 'manager' | 'shopkeeper';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type TrolleyStatus = 'available' | 'active' | 'billing';

export type SessionStatus = 'shopping' | 'ready_for_billing' | 'verified' | 'completed';

export interface AuthUser {
  id: number;
  userCode: string;
  role: UserRole;
  name: string;
  email: string;
  mobile: string;
  isActive: boolean;
  counterNumber: string | null;
  createdAt: string;
}

export interface Product {
  id: number;
  productCode: string;
  barcode: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  lowStockThreshold: number;
  stockStatus: StockStatus;
  imageUrl: string;
  updatedAt: string;
}

export interface Trolley {
  id: number;
  trolleyNumber: string;
  qrPayload: string;
  status: TrolleyStatus;
  activeSessionId: number | null;
  customerName?: string | null;
  customerCode?: string | null;
  itemCount?: number;
  updatedAt: string;
}

export interface CartItem {
  id: number;
  sessionId: number;
  productId: number;
  productCode: string;
  barcode: string;
  productName: string;
  category: string;
  unitPrice: number;
  quantity: number;
  availableStock: number;
  imageUrl: string;
  lineTotal: number;
}

export interface ShoppingSession {
  id: number;
  sessionCode: string;
  customerId: number;
  customerCode: string;
  customerName: string;
  customerMobile: string;
  trolleyId: number;
  trolleyNumber: string;
  qrPayload: string;
  status: SessionStatus;
  tokenNumber: string | null;
  assignedCounter: string | null;
  tokenIssuedAt: string | null;
  calledAt: string | null;
  queuePosition: number | null;
  verifiedByShopkeeperId: number | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  createdAt: string;
  completedAt: string | null;
  items: CartItem[];
  totals: CartTotals;
}

export interface CounterTokenQueueItem {
  sessionId: number;
  tokenNumber: string;
  trolleyNumber: string;
  customerName: string;
  customerCode: string;
  status: SessionStatus;
  itemCount: number;
  estimatedTotal: number;
  tokenIssuedAt: string | null;
  calledAt: string | null;
}

export interface CounterLiveBoardEntry {
  counterNumber: string;
  shopkeeperName: string | null;
  shopkeeperCode: string | null;
  currentTokenNumber: string | null;
  currentTrolleyNumber: string | null;
  currentSessionId: number | null;
  currentStatus: SessionStatus | null;
  nextTokenNumber: string | null;
  nextTrolleyNumber: string | null;
  waitingCount: number;
  waitingTokens: CounterTokenQueueItem[];
}

export interface CartTotals {
  itemCount: number;
  uniqueCount: number;
  subtotal: number;
  taxAmount: number;
  estimatedTotal: number;
}

export interface BillItemSnapshot {
  productId: number;
  productCode: string;
  barcode: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface BillRecord {
  id: number;
  billNumber: string;
  sessionId: number;
  sessionCode: string;
  tokenNumber: string | null;
  trolleyNumber: string;
  customerId: number;
  customerCode: string;
  customerName: string;
  shopkeeperId: number;
  shopkeeperName: string;
  counterNumber: string;
  items: BillItemSnapshot[];
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  paymentMode: string;
  createdAt: string;
}

export interface ActivityLog {
  id: number;
  actorId: number;
  actorName: string;
  actorRole: UserRole;
  action: string;
  details: string;
  createdAt: string;
}

export interface ManagerDashboardMetrics {
  totalProducts: number;
  totalStockUnits: number;
  totalCustomers: number;
  activeTrolleys: number;
  totalTrolleys: number;
  totalShopkeepers: number;
  activeShopkeepers: number;
  totalSales: number;
  totalBills: number;
  lowStockProducts: Product[];
}

export interface CounterSalesBreakdown {
  counterNumber: string;
  bills: number;
  revenue: number;
}

export interface PaymentModeBreakdown {
  paymentMode: string;
  bills: number;
  revenue: number;
}

export interface SalesReportData {
  dailySales: Array<{ label: string; revenue: number; bills: number }>;
  weeklySales: Array<{ label: string; revenue: number; bills: number }>;
  monthlySales: Array<{ label: string; revenue: number; bills: number }>;
  productWiseSales: Array<{
    productCode: string;
    productName: string;
    category: string;
    unitsSold: number;
    revenue: number;
  }>;
  counterBreakdown: CounterSalesBreakdown[];
  paymentBreakdown: PaymentModeBreakdown[];
  averageBillValue: number;
  billingHistory: BillRecord[];
  shoppingHistory: Array<{
    sessionCode: string;
    customerName: string;
    customerCode: string;
    trolleyNumber: string;
    status: SessionStatus;
    itemCount: number;
    totalAmount: number;
    createdAt: string;
    completedAt: string | null;
  }>;
}

export type RealtimeCartAction =
  | 'trolley_connected'
  | 'trolley_removed'
  | 'item_scanned'
  | 'item_updated'
  | 'item_removed'
  | 'ready_for_billing';

export type RealtimeCounterAction =
  | 'token_called'
  | 'session_verified'
  | 'checkout_completed';

export type RealtimeCatalogAction =
  | 'product_created'
  | 'product_updated'
  | 'product_deleted'
  | 'trolley_created'
  | 'shopkeeper_updated';

export type RealtimeEventPayload =
  | {
      type: 'sync:cart';
      timestamp: string;
      payload: {
        action: RealtimeCartAction;
        customerId: number;
        trolleyNumber: string;
        productName?: string;
        quantity?: number;
        session: ShoppingSession | null;
        counterBoard: CounterLiveBoardEntry[];
      };
    }
  | {
      type: 'sync:counter';
      timestamp: string;
      payload: {
        action: RealtimeCounterAction;
        customerId: number;
        trolleyNumber: string;
        tokenNumber?: string | null;
        session: ShoppingSession | null;
        bill?: BillRecord;
        counterBoard: CounterLiveBoardEntry[];
      };
    }
  | {
      type: 'sync:catalog';
      timestamp: string;
      payload: {
        action: RealtimeCatalogAction;
      };
    };

