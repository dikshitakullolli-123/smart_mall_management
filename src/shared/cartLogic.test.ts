import test from 'node:test';
import assert from 'node:assert/strict';
import {
  billsToCsv,
  calculateCartTotals,
  computeStockStatus,
  filterBills,
  formatCompactCurrency,
  formatCurrency,
  formatLiveTokenNumber,
  normalizeBarcode,
  parseNextTokenSequence,
  parseTrolleyCode,
  pickBalancedCounter,
  summarizeCounterAndPayment,
  upsertCartItem,
  validateSignupFields,
} from './cartLogic.ts';
import { TRANSLATIONS, translate, translateCategory, translateStatus, type TranslationKey } from './i18n.ts';
import type { BillRecord, CartItem } from './types.ts';

const sampleProduct = {
  id: 1,
  sessionId: 10,
  productId: 101,
  productCode: 'PRD-1001',
  barcode: '8901058851234',
  productName: 'Atlantic Whole Bean Coffee (340g)',
  category: 'Beverages',
  unitPrice: 14.5,
  availableStock: 5,
  imageUrl: '/src/assets/images/prod_arabica_coffee_1797072115833.jpg',
};

test('upsertCartItem prevents duplicate rows and increments quantity on rescan', () => {
  const first = upsertCartItem([], sampleProduct, 1);
  assert.equal(first.error, undefined);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].quantity, 1);
  assert.equal(first.items[0].lineTotal, 14.5);

  const second = upsertCartItem(first.items, sampleProduct, 1);
  assert.equal(second.error, undefined);
  assert.equal(second.items.length, 1);
  assert.equal(second.items[0].quantity, 2);
  assert.equal(second.items[0].lineTotal, 29.0);
});

test('upsertCartItem blocks exceeding stock and removes item when quantity reaches zero', () => {
  const initial: CartItem[] = [
    {
      ...sampleProduct,
      id: 1,
      quantity: 4,
      lineTotal: 58,
    },
  ];
  const overStock = upsertCartItem(initial, sampleProduct, 2);
  assert.ok(overStock.error);
  assert.equal(overStock.items[0].quantity, 4);

  const removed = upsertCartItem(initial, sampleProduct, -4);
  assert.equal(removed.items.length, 0);
});

test('calculateCartTotals computes itemCount, subtotal, 5% tax, and estimatedTotal', () => {
  const totals = calculateCartTotals([
    { unitPrice: 14.5, quantity: 2 },
    { unitPrice: 4.25, quantity: 1 },
  ]);
  assert.equal(totals.itemCount, 3);
  assert.equal(totals.uniqueCount, 2);
  assert.equal(totals.subtotal, 33.25);
  assert.equal(totals.taxAmount, 1.66);
  assert.equal(totals.estimatedTotal, 34.91);
});

test('computeStockStatus categorizes out_of_stock, low_stock, and in_stock', () => {
  assert.equal(computeStockStatus(0, 10), 'out_of_stock');
  assert.equal(computeStockStatus(6, 10), 'low_stock');
  assert.equal(computeStockStatus(11, 10), 'in_stock');
});

test('parseTrolleyCode and normalizeBarcode handle QR payloads and whitespace', () => {
  assert.equal(parseTrolleyCode('SMARTMALL:TROLLEY:trl-101'), 'TRL-101');
  assert.equal(parseTrolleyCode('  trl-104 '), 'TRL-104');
  assert.equal(normalizeBarcode(' 8901 0588 51234 '), '8901058851234');
});

test('validateSignupFields rejects mismatched passwords and invalid mobile numbers', () => {
  const mismatch = validateSignupFields({
    role: 'customer',
    name: 'Aarav Sharma',
    email: 'aarav@example.com',
    mobile: '9876543210',
    password: 'Password1',
    confirmPassword: 'Password2',
  });
  assert.match(mismatch ?? '', /do not match/i);

  const valid = validateSignupFields({
    role: 'shopkeeper',
    name: 'Priya Nair',
    email: 'priya@example.com',
    mobile: '9876543210',
    password: 'Password1',
    confirmPassword: 'Password1',
  });
  assert.equal(valid, null);
});

test('formatCurrency formats amounts in Indian Rupees (₹)', () => {
  assert.equal(formatCurrency(2499), '₹2,499.00');
  assert.equal(formatCompactCurrency(1250), '₹1,250');
});

test('i18n translations have complete English and Kannada parity and interpolate variables', () => {
  const enKeys = Object.keys(TRANSLATIONS.en) as TranslationKey[];
  for (const key of enKeys) {
    assert.ok(TRANSLATIONS.kn[key] && TRANSLATIONS.kn[key].trim().length > 0, `Missing Kannada key: ${key}`);
  }
  assert.equal(translate('en', 'navCart', { count: 3 }), 'Cart (3)');
  assert.equal(translate('kn', 'navCart', { count: 3 }), 'ಕಾರ್ಟ್ (3)');
  assert.equal(translateStatus('kn', 'available'), 'ಲಭ್ಯವಿದೆ');
  assert.equal(translateCategory('kn', 'Beverages'), 'ಪಾನೀಯಗಳು');
});

test('live counter token helpers format sequences and balance counters', () => {
  assert.equal(formatLiveTokenNumber(1), 'T-001');
  assert.equal(formatLiveTokenNumber(24), 'T-024');
  assert.equal(formatLiveTokenNumber(108), 'T-108');
  assert.equal(parseNextTokenSequence([null, 'T-001', 'T-009', 'T-004']), 10);
  assert.equal(parseNextTokenSequence([]), 1);

  assert.equal(
    pickBalancedCounter(['Counter 02', 'Counter 01'], { 'Counter 01': 2, 'Counter 02': 1 }),
    'Counter 02',
  );
  assert.equal(pickBalancedCounter([], {}), 'Counter 01');
});

test('filterBills, summarizeCounterAndPayment, and billsToCsv process billing records accurately', () => {
  const bills: BillRecord[] = [
    {
      id: 1,
      billNumber: 'BILL-2026-1001',
      sessionId: 1,
      sessionCode: 'SES-1001',
      tokenNumber: 'T-001',
      trolleyNumber: 'TRL-101',
      customerId: 1,
      customerCode: 'CUS-1001',
      customerName: 'Aarav Sharma',
      shopkeeperId: 4,
      shopkeeperName: 'Priya Nair',
      counterNumber: 'Counter 01',
      items: [
        {
          productId: 1,
          productCode: 'PRD-1001',
          barcode: '8901058851234',
          productName: 'Coffee',
          unitPrice: 500,
          quantity: 2,
          lineTotal: 1000,
        },
      ],
      subtotal: 1000,
      taxAmount: 50,
      totalAmount: 1050,
      paymentMode: 'Demo UPI',
      createdAt: '2026-12-15T10:00:00.000Z',
    },
    {
      id: 2,
      billNumber: 'BILL-2026-1002',
      sessionId: 2,
      sessionCode: 'SES-1002',
      tokenNumber: 'T-002',
      trolleyNumber: 'TRL-102',
      customerId: 2,
      customerCode: 'CUS-1002',
      customerName: 'Meera Kapoor',
      shopkeeperId: 5,
      shopkeeperName: 'Rohan Verma',
      counterNumber: 'Counter 02',
      items: [
        {
          productId: 2,
          productCode: 'PRD-1002',
          barcode: '8901058852002',
          productName: 'Olive Oil',
          unitPrice: 900,
          quantity: 1,
          lineTotal: 900,
        },
      ],
      subtotal: 900,
      taxAmount: 45,
      totalAmount: 945,
      paymentMode: 'Demo Cashless',
      createdAt: '2026-12-16T09:00:00.000Z',
    },
  ];

  assert.equal(filterBills(bills, 'T-002').length, 1);
  assert.equal(filterBills(bills, '', 'Counter 01', 'ALL')[0].billNumber, 'BILL-2026-1001');
  assert.equal(filterBills(bills, '', 'ALL', 'Demo UPI').length, 1);

  const summary = summarizeCounterAndPayment(bills);
  assert.equal(summary.averageBillValue, 997.5);
  assert.equal(summary.counterBreakdown[0].counterNumber, 'Counter 01');
  assert.equal(summary.paymentBreakdown.length, 2);

  const csv = billsToCsv(bills);
  assert.match(csv, /^Bill Number,Token Number,Trolley/);
  assert.match(csv, /BILL-2026-1001,T-001,TRL-101,Aarav Sharma/);
});


