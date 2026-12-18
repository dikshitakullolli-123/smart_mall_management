import type {
  BillRecord,
  CartItem,
  CartTotals,
  CounterSalesBreakdown,
  PaymentModeBreakdown,
  StockStatus,
  UserRole,
} from './types.ts';

export const TAX_RATE = 0.05; // 5% retail GST/VAT for demo billing clarity

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrCompactFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatCurrency(amount: number): string {
  return inrFormatter.format(roundCurrency(amount));
}

export function formatCompactCurrency(amount: number): string {
  return inrCompactFormatter.format(Math.round(amount));
}

export function computeStockStatus(stock: number, lowStockThreshold = 10): StockStatus {
  if (stock <= 0) return 'out_of_stock';
  if (stock <= lowStockThreshold) return 'low_stock';
  return 'in_stock';
}

export function calculateCartTotals(
  items: ReadonlyArray<{ unitPrice: number; quantity: number }>,
): CartTotals {
  let itemCount = 0;
  let subtotal = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity));
    if (qty > 0) {
      itemCount += qty;
      subtotal += item.unitPrice * qty;
    }
  }

  const roundedSubtotal = roundCurrency(subtotal);
  const taxAmount = roundCurrency(roundedSubtotal * TAX_RATE);
  const estimatedTotal = roundCurrency(roundedSubtotal + taxAmount);

  return {
    itemCount,
    uniqueCount: items.filter((i) => i.quantity > 0).length,
    subtotal: roundedSubtotal,
    taxAmount,
    estimatedTotal,
  };
}

export function upsertCartItem(
  items: ReadonlyArray<CartItem>,
  incoming: {
    id?: number;
    sessionId: number;
    productId: number;
    productCode: string;
    barcode: string;
    productName: string;
    category: string;
    unitPrice: number;
    availableStock: number;
    imageUrl: string;
  },
  delta: number,
): { items: CartItem[]; error?: string } {
  const existingIndex = items.findIndex((item) => item.productId === incoming.productId);

  if (existingIndex === -1) {
    if (delta <= 0) {
      return { items: [...items] };
    }
    if (incoming.availableStock < delta) {
      return {
        items: [...items],
        error: `Insufficient stock for ${incoming.productName}. Available: ${incoming.availableStock}.`,
      };
    }
    const newItem: CartItem = {
      id: incoming.id ?? Date.now(),
      sessionId: incoming.sessionId,
      productId: incoming.productId,
      productCode: incoming.productCode,
      barcode: incoming.barcode,
      productName: incoming.productName,
      category: incoming.category,
      unitPrice: roundCurrency(incoming.unitPrice),
      quantity: delta,
      availableStock: incoming.availableStock,
      imageUrl: incoming.imageUrl,
      lineTotal: roundCurrency(incoming.unitPrice * delta),
    };
    return { items: [...items, newItem] };
  }

  const existing = items[existingIndex];
  const nextQty = existing.quantity + delta;

  if (nextQty <= 0) {
    return {
      items: items.filter((item) => item.productId !== incoming.productId),
    };
  }

  if (nextQty > incoming.availableStock) {
    return {
      items: [...items],
      error: `Only ${incoming.availableStock} units of ${incoming.productName} are in stock.`,
    };
  }

  const updated = items.map((item, idx) =>
    idx === existingIndex
      ? {
          ...item,
          unitPrice: roundCurrency(incoming.unitPrice),
          availableStock: incoming.availableStock,
          quantity: nextQty,
          lineTotal: roundCurrency(incoming.unitPrice * nextQty),
        }
      : item,
  );

  return { items: updated };
}

export function normalizeBarcode(raw: string): string {
  return raw.trim().replace(/\s+/g, '');
}

export function parseTrolleyCode(rawInput: string): string {
  const trimmed = rawInput.trim().toUpperCase();
  if (!trimmed) return '';
  if (trimmed.startsWith('SMARTMALL:TROLLEY:')) {
    return trimmed.slice('SMARTMALL:TROLLEY:'.length).trim();
  }
  return trimmed;
}

export function validateSignupFields(input: {
  role: UserRole;
  name: string;
  email: string;
  mobile: string;
  password: string;
  confirmPassword: string;
}): string | null {
  if (!['customer', 'manager', 'shopkeeper'].includes(input.role)) {
    return 'Please select a valid user role.';
  }
  if (input.name.trim().length < 2) {
    return 'Full name must be at least 2 characters.';
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(input.email.trim())) {
    return 'Please enter a valid email address.';
  }
  const digits = input.mobile.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return 'Mobile number must contain 10 to 15 digits.';
  }
  if (input.password.length < 6) {
    return 'Password must be at least 6 characters long.';
  }
  if (input.password !== input.confirmPassword) {
    return 'Password and confirm password do not match.';
  }
  return null;
}

export function formatLiveTokenNumber(sequence: number): string {
  const safeSeq = Math.max(1, Math.floor(sequence));
  return `T-${String(safeSeq).padStart(3, '0')}`;
}

export function parseNextTokenSequence(existingTokens: ReadonlyArray<string | null | undefined>): number {
  let maxSeq = 0;
  for (const raw of existingTokens) {
    if (!raw) continue;
    const match = /^T-(\d+)$/i.exec(raw.trim());
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxSeq) {
        maxSeq = n;
      }
    }
  }
  return maxSeq + 1;
}

export function pickBalancedCounter(
  activeCounters: ReadonlyArray<string>,
  queueCountsByCounter: Readonly<Record<string, number>>,
): string {
  const uniqueSorted = Array.from(
    new Set(activeCounters.map((c) => c.trim()).filter((c) => c.length > 0)),
  ).sort((a, b) => a.localeCompare(b));

  if (uniqueSorted.length === 0) {
    return 'Counter 01';
  }

  let bestCounter = uniqueSorted[0];
  let bestCount = queueCountsByCounter[bestCounter] ?? 0;

  for (let i = 1; i < uniqueSorted.length; i += 1) {
    const candidate = uniqueSorted[i];
    const count = queueCountsByCounter[candidate] ?? 0;
    if (count < bestCount) {
      bestCounter = candidate;
      bestCount = count;
    }
  }

  return bestCounter;
}

export function filterBills(
  bills: ReadonlyArray<BillRecord>,
  query: string,
  counterFilter = 'ALL',
  paymentFilter = 'ALL',
): BillRecord[] {
  const q = query.trim().toLowerCase();
  return bills.filter((bill) => {
    if (counterFilter !== 'ALL' && bill.counterNumber !== counterFilter) {
      return false;
    }
    if (paymentFilter !== 'ALL' && bill.paymentMode !== paymentFilter) {
      return false;
    }
    if (!q) return true;
    return (
      bill.billNumber.toLowerCase().includes(q) ||
      (bill.tokenNumber ?? '').toLowerCase().includes(q) ||
      bill.trolleyNumber.toLowerCase().includes(q) ||
      bill.customerName.toLowerCase().includes(q) ||
      bill.customerCode.toLowerCase().includes(q) ||
      bill.shopkeeperName.toLowerCase().includes(q) ||
      bill.counterNumber.toLowerCase().includes(q)
    );
  });
}

export function summarizeCounterAndPayment(bills: ReadonlyArray<BillRecord>): {
  counterBreakdown: CounterSalesBreakdown[];
  paymentBreakdown: PaymentModeBreakdown[];
  averageBillValue: number;
} {
  const counterMap = new Map<string, CounterSalesBreakdown>();
  const paymentMap = new Map<string, PaymentModeBreakdown>();
  let totalRevenue = 0;

  for (const bill of bills) {
    totalRevenue += bill.totalAmount;
    const cEntry = counterMap.get(bill.counterNumber) ?? {
      counterNumber: bill.counterNumber,
      bills: 0,
      revenue: 0,
    };
    cEntry.bills += 1;
    cEntry.revenue = roundCurrency(cEntry.revenue + bill.totalAmount);
    counterMap.set(bill.counterNumber, cEntry);

    const pEntry = paymentMap.get(bill.paymentMode) ?? {
      paymentMode: bill.paymentMode,
      bills: 0,
      revenue: 0,
    };
    pEntry.bills += 1;
    pEntry.revenue = roundCurrency(pEntry.revenue + bill.totalAmount);
    paymentMap.set(bill.paymentMode, pEntry);
  }

  const counterBreakdown = Array.from(counterMap.values()).sort((a, b) => b.revenue - a.revenue);
  const paymentBreakdown = Array.from(paymentMap.values()).sort((a, b) => b.revenue - a.revenue);
  const averageBillValue = bills.length > 0 ? roundCurrency(totalRevenue / bills.length) : 0;

  return { counterBreakdown, paymentBreakdown, averageBillValue };
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function billsToCsv(bills: ReadonlyArray<BillRecord>): string {
  const headers = [
    'Bill Number',
    'Token Number',
    'Trolley',
    'Customer',
    'Customer ID',
    'Counter',
    'Shopkeeper',
    'Payment Mode',
    'Items Count',
    'Subtotal (INR)',
    'Tax (INR)',
    'Total Amount (INR)',
    'Date',
  ];
  const rows = bills.map((b) => {
    const itemCount = b.items.reduce((acc, i) => acc + i.quantity, 0);
    return [
      b.billNumber,
      b.tokenNumber ?? '',
      b.trolleyNumber,
      b.customerName,
      b.customerCode,
      b.counterNumber,
      b.shopkeeperName,
      b.paymentMode,
      itemCount,
      b.subtotal.toFixed(2),
      b.taxAmount.toFixed(2),
      b.totalAmount.toFixed(2),
      b.createdAt,
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

