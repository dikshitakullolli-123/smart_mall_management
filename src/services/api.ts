import type {
  ActivityLog,
  AuthUser,
  BillRecord,
  CounterLiveBoardEntry,
  ManagerDashboardMetrics,
  Product,
  SalesReportData,
  ShoppingSession,
  Trolley,
  UserRole,
} from '../shared/types.ts';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function createScopedApi(getToken: () => string | null) {
  async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    if (!headers.has('Content-Type') && options.body) {
      headers.set('Content-Type', 'application/json');
    }
    const token = getToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(url, { ...options, headers });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(typeof data.error === 'string' ? data.error : `Request failed (${res.status})`);
    }
    return data as T;
  }

  return {
    auth: {
      signup(
        role: UserRole,
        payload: {
          name: string;
          email: string;
          mobile: string;
          password: string;
          confirmPassword: string;
        },
      ) {
        return request<{ token: string; user: AuthUser }>(`/api/auth/${role}/signup`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      },
      login(role: UserRole, payload: { email: string; password: string }) {
        return request<{ token: string; user: AuthUser }>(`/api/auth/${role}/login`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      },
      demoLogin(role: UserRole) {
        return request<{ token: string; user: AuthUser }>(`/api/auth/${role}/demo`, {
          method: 'POST',
        });
      },
      forgotPassword(
        role: UserRole,
        payload: { email: string; mobile: string; newPassword: string; confirmPassword: string },
      ) {
        return request<{ message: string }>(`/api/auth/${role}/forgot-password`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      },
      me() {
        return request<{ user: AuthUser }>('/api/auth/me');
      },
    },

    shared: {
      listProducts() {
        return request<{ products: Product[] }>('/api/products');
      },
      lookupBarcode(barcode: string) {
        return request<{ product: Product }>(`/api/products/barcode/${encodeURIComponent(barcode)}`);
      },
      listTrolleys() {
        return request<{ trolleys: Trolley[] }>('/api/trolleys');
      },
      listLiveCounters() {
        return request<{ counters: CounterLiveBoardEntry[] }>('/api/counters/live');
      },
    },

    customer: {
      updateProfile(payload: { name: string; email: string; mobile: string }) {
        return request<{ user: AuthUser }>('/api/customer/profile', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      },
      getSession() {
        return request<{ session: ShoppingSession | null; counterBoard: CounterLiveBoardEntry[] }>(
          '/api/customer/session',
        );
      },
      connectTrolley(trolleyCode: string) {
        return request<{ session: ShoppingSession }>('/api/customer/trolley/connect', {
          method: 'POST',
          body: JSON.stringify({ trolleyCode }),
        });
      },
      disconnectTrolley() {
        return request<{ session: null; releasedTrolleyNumber?: string }>('/api/customer/trolley', {
          method: 'DELETE',
        });
      },
      scanBarcode(barcode: string) {
        return request<{ scannedProduct: Product; session: ShoppingSession }>('/api/customer/cart/scan', {
          method: 'POST',
          body: JSON.stringify({ barcode }),
        });
      },
      updateCartQuantity(productId: number, quantity: number) {
        return request<{ session: ShoppingSession }>(`/api/customer/cart/item/${productId}`, {
          method: 'PATCH',
          body: JSON.stringify({ quantity }),
        });
      },
      removeCartItem(productId: number) {
        return request<{ session: ShoppingSession }>(`/api/customer/cart/item/${productId}`, {
          method: 'DELETE',
        });
      },
      markReadyForBilling() {
        return request<{ session: ShoppingSession; counterBoard: CounterLiveBoardEntry[] }>(
          '/api/customer/session/ready',
          {
            method: 'POST',
          },
        );
      },
      getHistory() {
        return request<{ history: BillRecord[] }>('/api/customer/history');
      },
    },

    shopkeeper: {
      getOverview() {
        return request<{
          trolleys: Trolley[];
          activeSessions: ShoppingSession[];
          completedBills: BillRecord[];
          counterBoard: CounterLiveBoardEntry[];
        }>('/api/shopkeeper/overview');
      },
      lookupTrolley(trolleyCode: string) {
        return request<{
          trolley: { id: number; trolleyNumber: string; qrPayload: string; status: string };
          session: ShoppingSession | null;
        }>(`/api/shopkeeper/trolley/${encodeURIComponent(trolleyCode)}`);
      },
      callNextToken() {
        return request<{ session: ShoppingSession; counterBoard: CounterLiveBoardEntry[] }>(
          '/api/shopkeeper/counter/call-next',
          {
            method: 'POST',
          },
        );
      },
      verifySession(sessionId: number) {
        return request<{ session: ShoppingSession; counterBoard: CounterLiveBoardEntry[] }>(
          `/api/shopkeeper/session/${sessionId}/verify`,
          {
            method: 'POST',
          },
        );
      },
      checkoutSession(sessionId: number, paymentMode: string) {
        return request<{ bill: BillRecord; counterBoard: CounterLiveBoardEntry[] }>(
          `/api/shopkeeper/session/${sessionId}/checkout`,
          {
            method: 'POST',
            body: JSON.stringify({ paymentMode }),
          },
        );
      },
    },

    manager: {
      getDashboard() {
        return request<{ metrics: ManagerDashboardMetrics; counterBoard: CounterLiveBoardEntry[] }>(
          '/api/manager/dashboard',
        );
      },
      createProduct(payload: {
        productCode?: string;
        barcode: string;
        name: string;
        category: string;
        price: number;
        stock: number;
        lowStockThreshold?: number;
        imageUrl: string;
      }) {
        return request<{ product: Product }>('/api/manager/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      },
      updateProduct(
        id: number,
        payload: {
          productCode: string;
          barcode: string;
          name: string;
          category: string;
          price: number;
          stock: number;
          lowStockThreshold: number;
          imageUrl: string;
        },
      ) {
        return request<{ product: Product }>(`/api/manager/products/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      },
      deleteProduct(id: number) {
        return request<{ deleted: boolean }>(`/api/manager/products/${id}`, {
          method: 'DELETE',
        });
      },
      createTrolley(trolleyNumber?: string) {
        return request<{ trolleys: Trolley[] }>('/api/manager/trolleys', {
          method: 'POST',
          body: JSON.stringify({ trolleyNumber }),
        });
      },
      listShopkeepers() {
        return request<{ shopkeepers: AuthUser[]; activityLogs: ActivityLog[] }>('/api/manager/shopkeepers');
      },
      createShopkeeper(payload: {
        name: string;
        email: string;
        mobile: string;
        password: string;
        counterNumber: string;
      }) {
        return request<{ shopkeeper: AuthUser }>('/api/manager/shopkeepers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      },
      updateShopkeeper(
        id: number,
        payload: {
          name: string;
          email: string;
          mobile: string;
          counterNumber: string;
          isActive: boolean;
        },
      ) {
        return request<{ shopkeeper: AuthUser }>(`/api/manager/shopkeepers/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      },
      getReports() {
        return request<{ reports: SalesReportData }>('/api/manager/reports');
      },
    },
  };
}

export const api = createScopedApi(() => memoryToken);

