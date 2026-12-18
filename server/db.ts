import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';
import type {
  ActivityLog,
  AuthUser,
  BillItemSnapshot,
  BillRecord,
  CartItem,
  CounterLiveBoardEntry,
  CounterTokenQueueItem,
  Product,
  SessionStatus,
  ShoppingSession,
  Trolley,
  UserRole,
} from '../src/shared/types.ts';
import {
  calculateCartTotals,
  computeStockStatus,
  formatLiveTokenNumber,
  parseNextTokenSequence,
  pickBalancedCounter,
  roundCurrency,
} from '../src/shared/cartLogic.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'smart_mall.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_code TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK(role IN ('customer', 'manager', 'shopkeeper')),
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    mobile TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    counter_number TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_code TEXT NOT NULL UNIQUE,
    barcode TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL CHECK(price >= 0),
    stock INTEGER NOT NULL CHECK(stock >= 0),
    low_stock_threshold INTEGER NOT NULL DEFAULT 10,
    image_url TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trolleys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trolley_number TEXT NOT NULL UNIQUE,
    qr_payload TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK(status IN ('available', 'active', 'billing')) DEFAULT 'available',
    active_session_id INTEGER,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shopping_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_code TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES users(id),
    trolley_id INTEGER NOT NULL REFERENCES trolleys(id),
    trolley_number TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('shopping', 'ready_for_billing', 'verified', 'completed')) DEFAULT 'shopping',
    token_number TEXT,
    assigned_counter TEXT,
    token_issued_at TEXT,
    called_at TEXT,
    verified_by_shopkeeper_id INTEGER REFERENCES users(id),
    verified_at TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS cart_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES shopping_sessions(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    UNIQUE(session_id, product_id)
  );

  CREATE TABLE IF NOT EXISTS bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_number TEXT NOT NULL UNIQUE,
    session_id INTEGER NOT NULL UNIQUE REFERENCES shopping_sessions(id),
    token_number TEXT,
    trolley_number TEXT NOT NULL,
    customer_id INTEGER NOT NULL REFERENCES users(id),
    customer_name TEXT NOT NULL,
    shopkeeper_id INTEGER NOT NULL REFERENCES users(id),
    shopkeeper_name TEXT NOT NULL,
    counter_number TEXT NOT NULL,
    items_json TEXT NOT NULL,
    subtotal REAL NOT NULL,
    tax_amount REAL NOT NULL,
    total_amount REAL NOT NULL,
    payment_mode TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    actor_name TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

export function mapUserRow(row: Record<string, unknown>): AuthUser {
  return {
    id: Number(row.id),
    userCode: String(row.user_code),
    role: String(row.role) as UserRole,
    name: String(row.name),
    email: String(row.email),
    mobile: String(row.mobile),
    isActive: Number(row.is_active) === 1,
    counterNumber: row.counter_number ? String(row.counter_number) : null,
    createdAt: String(row.created_at),
  };
}

export function mapProductRow(row: Record<string, unknown>): Product {
  const stock = Number(row.stock);
  const lowStockThreshold = Number(row.low_stock_threshold ?? 10);
  return {
    id: Number(row.id),
    productCode: String(row.product_code),
    barcode: String(row.barcode),
    name: String(row.name),
    category: String(row.category),
    price: roundCurrency(Number(row.price)),
    stock,
    lowStockThreshold,
    stockStatus: computeStockStatus(stock, lowStockThreshold),
    imageUrl: String(row.image_url),
    updatedAt: String(row.updated_at),
  };
}

export function logActivity(
  actorId: number,
  actorName: string,
  actorRole: UserRole,
  action: string,
  details: string,
): void {
  db.prepare(
    `INSERT INTO activity_logs (actor_id, actor_name, actor_role, action, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(actorId, actorName, actorRole, action, details, new Date().toISOString());
}

export function getNextCode(prefix: string, table: string, column: string): string {
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number };
  const base = 1001 + Number(row.cnt);
  let candidate = `${prefix}-${base}`;
  let offset = 1;
  while (db.prepare(`SELECT 1 FROM ${table} WHERE ${column} = ?`).get(candidate)) {
    candidate = `${prefix}-${base + offset}`;
    offset += 1;
  }
  return candidate;
}

export function buildSessionPayload(sessionRow: Record<string, unknown>): ShoppingSession {
  const sessionId = Number(sessionRow.id);
  const customer = db
    .prepare('SELECT id, user_code, name, mobile FROM users WHERE id = ?')
    .get(Number(sessionRow.customer_id)) as Record<string, unknown>;
  const trolley = db
    .prepare('SELECT id, trolley_number, qr_payload FROM trolleys WHERE id = ?')
    .get(Number(sessionRow.trolley_id)) as Record<string, unknown>;

  let verifiedByName: string | null = null;
  if (sessionRow.verified_by_shopkeeper_id) {
    const verifier = db
      .prepare('SELECT name FROM users WHERE id = ?')
      .get(Number(sessionRow.verified_by_shopkeeper_id)) as { name?: string } | undefined;
    verifiedByName = verifier?.name ?? null;
  }

  const rawItems = db
    .prepare(
      `SELECT
        ci.id,
        ci.session_id,
        ci.product_id,
        ci.quantity,
        p.product_code,
        p.barcode,
        p.name AS product_name,
        p.category,
        p.price AS unit_price,
        p.stock AS available_stock,
        p.image_url
      FROM cart_items ci
      INNER JOIN products p ON p.id = ci.product_id
      WHERE ci.session_id = ?
      ORDER BY ci.id ASC`,
    )
    .all(sessionId) as Array<Record<string, unknown>>;

  const items: CartItem[] = rawItems.map((r) => {
    const unitPrice = roundCurrency(Number(r.unit_price));
    const quantity = Number(r.quantity);
    return {
      id: Number(r.id),
      sessionId: Number(r.session_id),
      productId: Number(r.product_id),
      productCode: String(r.product_code),
      barcode: String(r.barcode),
      productName: String(r.product_name),
      category: String(r.category),
      unitPrice,
      quantity,
      availableStock: Number(r.available_stock),
      imageUrl: String(r.image_url),
      lineTotal: roundCurrency(unitPrice * quantity),
    };
  });

  const totals = calculateCartTotals(items);
  const tokenNumber = sessionRow.token_number ? String(sessionRow.token_number) : null;
  const assignedCounter = sessionRow.assigned_counter ? String(sessionRow.assigned_counter) : null;
  const status = String(sessionRow.status) as SessionStatus;

  let queuePosition: number | null = null;
  if (tokenNumber && status === 'verified') {
    queuePosition = 0;
  } else if (tokenNumber && status === 'ready_for_billing') {
    const posRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM shopping_sessions
         WHERE status = 'ready_for_billing'
           AND token_number IS NOT NULL
           AND COALESCE(assigned_counter, 'Counter 01') = COALESCE(?, 'Counter 01')
           AND id <= ?`,
      )
      .get(assignedCounter, sessionId) as { cnt: number };
    queuePosition = Math.max(1, Number(posRow.cnt));
  }

  return {
    id: sessionId,
    sessionCode: String(sessionRow.session_code),
    customerId: Number(customer.id),
    customerCode: String(customer.user_code),
    customerName: String(customer.name),
    customerMobile: String(customer.mobile),
    trolleyId: Number(trolley.id),
    trolleyNumber: String(trolley.trolley_number),
    qrPayload: String(trolley.qr_payload),
    status,
    tokenNumber,
    assignedCounter,
    tokenIssuedAt: sessionRow.token_issued_at ? String(sessionRow.token_issued_at) : null,
    calledAt: sessionRow.called_at ? String(sessionRow.called_at) : null,
    queuePosition,
    verifiedByShopkeeperId: sessionRow.verified_by_shopkeeper_id
      ? Number(sessionRow.verified_by_shopkeeper_id)
      : null,
    verifiedByName,
    verifiedAt: sessionRow.verified_at ? String(sessionRow.verified_at) : null,
    createdAt: String(sessionRow.created_at),
    completedAt: sessionRow.completed_at ? String(sessionRow.completed_at) : null,
    items,
    totals,
  };
}

export function mapBillRow(row: Record<string, unknown>): BillRecord {
  const customer = db
    .prepare('SELECT user_code FROM users WHERE id = ?')
    .get(Number(row.customer_id)) as { user_code?: string } | undefined;
  const session = db
    .prepare('SELECT session_code, token_number FROM shopping_sessions WHERE id = ?')
    .get(Number(row.session_id)) as { session_code?: string; token_number?: string | null } | undefined;

  let items: BillItemSnapshot[] = [];
  try {
    items = JSON.parse(String(row.items_json)) as BillItemSnapshot[];
  } catch {
    items = [];
  }

  const rawToken = row.token_number ?? session?.token_number ?? null;

  return {
    id: Number(row.id),
    billNumber: String(row.bill_number),
    sessionId: Number(row.session_id),
    sessionCode: session?.session_code ?? `SES-${row.session_id}`,
    tokenNumber: rawToken ? String(rawToken) : null,
    trolleyNumber: String(row.trolley_number),
    customerId: Number(row.customer_id),
    customerCode: customer?.user_code ?? `CUS-${row.customer_id}`,
    customerName: String(row.customer_name),
    shopkeeperId: Number(row.shopkeeper_id),
    shopkeeperName: String(row.shopkeeper_name),
    counterNumber: String(row.counter_number),
    items,
    subtotal: roundCurrency(Number(row.subtotal)),
    taxAmount: roundCurrency(Number(row.tax_amount)),
    totalAmount: roundCurrency(Number(row.total_amount)),
    paymentMode: String(row.payment_mode),
    createdAt: String(row.created_at),
  };
}

export function listTrolleysWithDetails(): Trolley[] {
  const rows = db
    .prepare(
      `SELECT
        t.*,
        s.customer_id,
        u.name AS customer_name,
        u.user_code AS customer_code,
        (SELECT COALESCE(SUM(ci.quantity), 0) FROM cart_items ci WHERE ci.session_id = t.active_session_id) AS item_count
      FROM trolleys t
      LEFT JOIN shopping_sessions s ON s.id = t.active_session_id
      LEFT JOIN users u ON u.id = s.customer_id
      ORDER BY t.trolley_number ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    trolleyNumber: String(r.trolley_number),
    qrPayload: String(r.qr_payload),
    status: String(r.status) as Trolley['status'],
    activeSessionId: r.active_session_id ? Number(r.active_session_id) : null,
    customerName: r.customer_name ? String(r.customer_name) : null,
    customerCode: r.customer_code ? String(r.customer_code) : null,
    itemCount: Number(r.item_count ?? 0),
    updatedAt: String(r.updated_at),
  }));
}

export function listRecentActivityLogs(limit = 30): ActivityLog[] {
  const rows = db
    .prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    actorId: Number(r.actor_id),
    actorName: String(r.actor_name),
    actorRole: String(r.actor_role) as UserRole,
    action: String(r.action),
    details: String(r.details),
    createdAt: String(r.created_at),
  }));
}

export function getNextLiveTokenNumber(): string {
  const sessionTokens = db
    .prepare('SELECT token_number FROM shopping_sessions WHERE token_number IS NOT NULL')
    .all() as Array<{ token_number: string | null }>;
  const billTokens = db
    .prepare('SELECT token_number FROM bills WHERE token_number IS NOT NULL')
    .all() as Array<{ token_number: string | null }>;

  const nextSeq = parseNextTokenSequence([
    ...sessionTokens.map((r) => r.token_number),
    ...billTokens.map((r) => r.token_number),
  ]);
  return formatLiveTokenNumber(nextSeq);
}

export function chooseBalancedCounter(): string {
  const activeShopkeepers = db
    .prepare(
      `SELECT DISTINCT COALESCE(counter_number, 'Counter 01') AS counter_number
       FROM users
       WHERE role = 'shopkeeper' AND is_active = 1`,
    )
    .all() as Array<{ counter_number: string }>;

  const counters = activeShopkeepers.map((r) => r.counter_number);
  const queueRows = db
    .prepare(
      `SELECT COALESCE(assigned_counter, 'Counter 01') AS counter_number, COUNT(*) AS cnt
       FROM shopping_sessions
       WHERE status IN ('ready_for_billing', 'verified') AND token_number IS NOT NULL
       GROUP BY COALESCE(assigned_counter, 'Counter 01')`,
    )
    .all() as Array<{ counter_number: string; cnt: number }>;

  const counts: Record<string, number> = {};
  for (const r of queueRows) {
    counts[r.counter_number] = Number(r.cnt);
  }
  return pickBalancedCounter(counters, counts);
}

export function listLiveCounterBoard(): CounterLiveBoardEntry[] {
  const staffRows = db
    .prepare(
      `SELECT user_code, name, COALESCE(counter_number, 'Counter 01') AS counter_number
       FROM users
       WHERE role = 'shopkeeper' AND is_active = 1
       ORDER BY id ASC`,
    )
    .all() as Array<{ user_code: string; name: string; counter_number: string }>;

  const counterStaffMap = new Map<string, { name: string; code: string }>();
  for (const r of staffRows) {
    if (!counterStaffMap.has(r.counter_number)) {
      counterStaffMap.set(r.counter_number, { name: r.name, code: r.user_code });
    }
  }
  if (counterStaffMap.size === 0) {
    counterStaffMap.set('Counter 01', { name: 'Counter Desk', code: 'SHP-1001' });
  }

  const queuedSessionRows = db
    .prepare(
      `SELECT * FROM shopping_sessions
       WHERE status IN ('ready_for_billing', 'verified')
         AND token_number IS NOT NULL
       ORDER BY
         CASE status WHEN 'verified' THEN 1 ELSE 2 END,
         CASE WHEN called_at IS NOT NULL THEN 1 ELSE 2 END,
         COALESCE(called_at, token_issued_at, created_at) ASC,
         id ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  const fallbackCounter = Array.from(counterStaffMap.keys()).sort((a, b) => a.localeCompare(b))[0] ?? 'Counter 01';
  const sessionsByCounter = new Map<string, ShoppingSession[]>();

  for (const row of queuedSessionRows) {
    const ses = buildSessionPayload(row);
    const targetCounter = ses.assignedCounter || fallbackCounter;
    if (!counterStaffMap.has(targetCounter)) {
      counterStaffMap.set(targetCounter, { name: ses.verifiedByName ?? 'Desk', code: '' });
    }
    const bucket = sessionsByCounter.get(targetCounter) ?? [];
    bucket.push(ses);
    sessionsByCounter.set(targetCounter, bucket);
  }

  const sortedCounters = Array.from(counterStaffMap.keys()).sort((a, b) => a.localeCompare(b));

  return sortedCounters.map((counterNumber) => {
    const staff = counterStaffMap.get(counterNumber);
    const list = sessionsByCounter.get(counterNumber) ?? [];

    const activeServing =
      list.find((s) => s.status === 'verified') ?? list.find((s) => Boolean(s.calledAt)) ?? null;
    const waitingList = list.filter((s) => s.id !== activeServing?.id);
    const nextInLine = waitingList[0] ?? null;

    const waitingTokens: CounterTokenQueueItem[] = list.map((s) => ({
      sessionId: s.id,
      tokenNumber: s.tokenNumber ?? '',
      trolleyNumber: s.trolleyNumber,
      customerName: s.customerName,
      customerCode: s.customerCode,
      status: s.status,
      itemCount: s.totals.itemCount,
      estimatedTotal: s.totals.estimatedTotal,
      tokenIssuedAt: s.tokenIssuedAt,
      calledAt: s.calledAt,
    }));

    return {
      counterNumber,
      shopkeeperName: staff?.name ?? null,
      shopkeeperCode: staff?.code ?? null,
      currentTokenNumber: activeServing?.tokenNumber ?? null,
      currentTrolleyNumber: activeServing?.trolleyNumber ?? null,
      currentSessionId: activeServing?.id ?? null,
      currentStatus: activeServing?.status ?? null,
      nextTokenNumber: nextInLine?.tokenNumber ?? null,
      nextTrolleyNumber: nextInLine?.trolleyNumber ?? null,
      waitingCount: waitingList.length,
      waitingTokens,
    };
  });
}

function seedDatabaseIfEmpty(): void {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (Number(userCount.cnt) > 0) return;

  const now = new Date().toISOString();
  const demoCred = hashPassword('Demo@1234');

  const insertUser = db.prepare(
    `INSERT INTO users (user_code, role, name, email, mobile, password_hash, salt, is_active, counter_number, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const customerRes = insertUser.run(
    'CUS-1001',
    'customer',
    'Aarav Sharma',
    'customer@smartmall.demo',
    '9876543210',
    demoCred.hash,
    demoCred.salt,
    1,
    null,
    1,
    now,
  );
  const customer2Res = insertUser.run(
    'CUS-1002',
    'customer',
    'Meera Kapoor',
    'meera.kapoor@smartmall.demo',
    '9876543219',
    demoCred.hash,
    demoCred.salt,
    1,
    null,
    0,
    now,
  );
  const managerRes = insertUser.run(
    'MGR-1001',
    'manager',
    'Vikram Mehta',
    'manager@smartmall.demo',
    '9876543200',
    demoCred.hash,
    demoCred.salt,
    1,
    null,
    1,
    now,
  );
  const shopkeeper1Res = insertUser.run(
    'SHP-1001',
    'shopkeeper',
    'Priya Nair',
    'shopkeeper@smartmall.demo',
    '9876543201',
    demoCred.hash,
    demoCred.salt,
    1,
    'Counter 01',
    1,
    now,
  );
  insertUser.run(
    'SHP-1002',
    'shopkeeper',
    'Rohan Verma',
    'rohan.counter2@smartmall.demo',
    '9876543202',
    demoCred.hash,
    demoCred.salt,
    1,
    'Counter 02',
    0,
    now,
  );

  const sampleProducts = [
    ['PRD-1001', '8901058851234', 'Atlantic Whole Bean Coffee (340g)', 'Beverages', 549.0, 42, 10, '/src/assets/images/prod_arabica_coffee_1797072115833.jpg'],
    ['PRD-1002', '8901058852002', 'Novo Extra Virgin Olive Oil (750ml)', 'Pantry', 899.0, 28, 10, '/src/assets/images/prod_olive_oil_1797072116459.jpg'],
    ['PRD-1003', '8901058853009', 'Oatitude Organic Oat Milk (1L)', 'Dairy & Alt', 199.0, 65, 12, '/src/assets/images/prod_oat_milk_1797072116771.jpg'],
    ['PRD-1004', '8901058854006', 'Aurora Wireless Studio Headphones', 'Electronics', 2499.0, 8, 10, '/src/assets/images/prod_headphones_1797072118482.jpg'],
    ['PRD-1005', '8901058855003', 'Artisan Country Sourdough Boule', 'Bakery', 165.0, 19, 8, '/src/assets/images/prod_sourdough_1797072116180.jpg'],
    ['PRD-1006', '8901058856000', 'Himalayan Wildflower Honey (500g)', 'Pantry', 349.0, 6, 10, 'svg:honey'],
    ['PRD-1007', '8901058857007', 'Royal Aged Basmati Rice (5kg)', 'Grains', 680.0, 34, 10, 'svg:rice'],
    ['PRD-1008', '8901058858004', 'Kyoto Matcha Green Tea Tin (100g)', 'Beverages', 495.0, 22, 10, 'svg:tea'],
    ['PRD-1009', '8901058859001', 'Alpine Greek Yogurt Tub (450g)', 'Dairy & Alt', 145.0, 4, 8, 'svg:yogurt'],
    ['PRD-1010', '8901058860007', 'USB-C Fast GaN Charger (45W)', 'Electronics', 1299.0, 15, 6, 'svg:charger'],
  ] as const;

  const insertProduct = db.prepare(
    `INSERT INTO products (product_code, barcode, name, category, price, stock, low_stock_threshold, image_url, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const p of sampleProducts) {
    insertProduct.run(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], now);
  }

  const insertTrolley = db.prepare(
    `INSERT INTO trolleys (trolley_number, qr_payload, status, active_session_id, updated_at)
     VALUES (?, ?, 'available', NULL, ?)`,
  );
  for (const num of ['TRL-101', 'TRL-102', 'TRL-103', 'TRL-104', 'TRL-105', 'TRL-106']) {
    insertTrolley.run(num, `SMARTMALL:TROLLEY:${num}`, now);
  }

  // Seed 3 historical completed sessions & bills so Reports & Shopping History are populated
  const customerId = Number(customerRes.lastInsertRowid);
  const customer2Id = Number(customer2Res.lastInsertRowid);
  const managerId = Number(managerRes.lastInsertRowid);
  const shopkeeperId = Number(shopkeeper1Res.lastInsertRowid);

  const historicalBills: Array<{
    daysAgo: number;
    customerId: number;
    customerName: string;
    trolleyNumber: string;
    trolleyId: number;
    sessionCode: string;
    billNumber: string;
    items: BillItemSnapshot[];
  }> = [
    {
      daysAgo: 5,
      customerId,
      customerName: 'Aarav Sharma',
      trolleyNumber: 'TRL-101',
      trolleyId: 1,
      sessionCode: 'SES-1001',
      billNumber: 'BILL-2026-1001',
      items: [
        { productId: 1, productCode: 'PRD-1001', barcode: '8901058851234', productName: 'Atlantic Whole Bean Coffee (340g)', unitPrice: 549.0, quantity: 2, lineTotal: 1098.0 },
        { productId: 3, productCode: 'PRD-1003', barcode: '8901058853009', productName: 'Oatitude Organic Oat Milk (1L)', unitPrice: 199.0, quantity: 3, lineTotal: 597.0 },
      ],
    },
    {
      daysAgo: 2,
      customerId: customer2Id,
      customerName: 'Meera Kapoor',
      trolleyNumber: 'TRL-102',
      trolleyId: 2,
      sessionCode: 'SES-1002',
      billNumber: 'BILL-2026-1002',
      items: [
        { productId: 4, productCode: 'PRD-1004', barcode: '8901058854006', productName: 'Aurora Wireless Studio Headphones', unitPrice: 2499.0, quantity: 1, lineTotal: 2499.0 },
        { productId: 5, productCode: 'PRD-1005', barcode: '8901058855003', productName: 'Artisan Country Sourdough Boule', unitPrice: 165.0, quantity: 2, lineTotal: 330.0 },
      ],
    },
    {
      daysAgo: 0,
      customerId,
      customerName: 'Aarav Sharma',
      trolleyNumber: 'TRL-103',
      trolleyId: 3,
      sessionCode: 'SES-1003',
      billNumber: 'BILL-2026-1003',
      items: [
        { productId: 2, productCode: 'PRD-1002', barcode: '8901058852002', productName: 'Novo Extra Virgin Olive Oil (750ml)', unitPrice: 899.0, quantity: 1, lineTotal: 899.0 },
        { productId: 7, productCode: 'PRD-1007', barcode: '8901058857007', productName: 'Royal Aged Basmati Rice (5kg)', unitPrice: 680.0, quantity: 1, lineTotal: 680.0 },
        { productId: 8, productCode: 'PRD-1008', barcode: '8901058858004', productName: 'Kyoto Matcha Green Tea Tin (100g)', unitPrice: 495.0, quantity: 1, lineTotal: 495.0 },
      ],
    },
  ];

  const insertSession = db.prepare(
    `INSERT INTO shopping_sessions (session_code, customer_id, trolley_id, trolley_number, status, verified_by_shopkeeper_id, verified_at, created_at, completed_at)
     VALUES (?, ?, ?, ?, 'completed', ?, ?, ?, ?)`,
  );
  const insertBill = db.prepare(
    `INSERT INTO bills (bill_number, session_id, trolley_number, customer_id, customer_name, shopkeeper_id, shopkeeper_name, counter_number, items_json, subtotal, tax_amount, total_amount, payment_mode, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  for (const b of historicalBills) {
    const dt = new Date(Date.now() - b.daysAgo * 24 * 60 * 60 * 1000).toISOString();
    const sRes = insertSession.run(
      b.sessionCode,
      b.customerId,
      b.trolleyId,
      b.trolleyNumber,
      shopkeeperId,
      dt,
      dt,
      dt,
    );
    const totals = calculateCartTotals(b.items);
    insertBill.run(
      b.billNumber,
      Number(sRes.lastInsertRowid),
      b.trolleyNumber,
      b.customerId,
      b.customerName,
      shopkeeperId,
      'Priya Nair',
      'Counter 01',
      JSON.stringify(b.items),
      totals.subtotal,
      totals.taxAmount,
      totals.estimatedTotal,
      'Demo Cashless',
      dt,
    );
  }

  logActivity(managerId, 'Vikram Mehta', 'manager', 'System Initialized', 'Loaded 10 sample products and 6 smart trolleys');
  logActivity(shopkeeperId, 'Priya Nair', 'shopkeeper', 'Counter Opened', 'Assigned to Counter 01 and verified 3 demo bills');
}

function migrateSeedPricesToInrIfNeeded(): void {
  const firstProd = db
    .prepare(`SELECT price FROM products WHERE product_code = 'PRD-1001'`)
    .get() as { price: number } | undefined;
  if (!firstProd || Number(firstProd.price) !== 14.5) return;

  const inrPrices: Array<[string, number]> = [
    ['PRD-1001', 549.0],
    ['PRD-1002', 899.0],
    ['PRD-1003', 199.0],
    ['PRD-1004', 2499.0],
    ['PRD-1005', 165.0],
    ['PRD-1006', 349.0],
    ['PRD-1007', 680.0],
    ['PRD-1008', 495.0],
    ['PRD-1009', 145.0],
    ['PRD-1010', 1299.0],
  ];
  const priceMap = new Map(inrPrices);
  const updateProd = db.prepare(`UPDATE products SET price = ? WHERE product_code = ?`);
  for (const [code, price] of inrPrices) {
    updateProd.run(price, code);
  }

  const billRows = db.prepare(`SELECT id, items_json FROM bills`).all() as Array<{ id: number; items_json: string }>;
  const updateBill = db.prepare(
    `UPDATE bills SET items_json = ?, subtotal = ?, tax_amount = ?, total_amount = ? WHERE id = ?`,
  );
  for (const row of billRows) {
    try {
      const items = JSON.parse(row.items_json) as BillItemSnapshot[];
      const updatedItems = items.map((item) => {
        const nextPrice = priceMap.get(item.productCode) ?? item.unitPrice;
        return {
          ...item,
          unitPrice: nextPrice,
          lineTotal: roundCurrency(nextPrice * item.quantity),
        };
      });
      const totals = calculateCartTotals(updatedItems);
      updateBill.run(JSON.stringify(updatedItems), totals.subtotal, totals.taxAmount, totals.estimatedTotal, row.id);
    } catch {
      // Ignore malformed rows
    }
  }
}

function migrateLiveTokenColumnsIfNeeded(): void {
  const sessionCols = db.prepare('PRAGMA table_info(shopping_sessions)').all() as Array<{ name: string }>;
  const sessionColSet = new Set(sessionCols.map((c) => c.name));
  if (!sessionColSet.has('token_number')) {
    db.exec('ALTER TABLE shopping_sessions ADD COLUMN token_number TEXT');
  }
  if (!sessionColSet.has('assigned_counter')) {
    db.exec('ALTER TABLE shopping_sessions ADD COLUMN assigned_counter TEXT');
  }
  if (!sessionColSet.has('token_issued_at')) {
    db.exec('ALTER TABLE shopping_sessions ADD COLUMN token_issued_at TEXT');
  }
  if (!sessionColSet.has('called_at')) {
    db.exec('ALTER TABLE shopping_sessions ADD COLUMN called_at TEXT');
  }

  const billCols = db.prepare('PRAGMA table_info(bills)').all() as Array<{ name: string }>;
  const billColSet = new Set(billCols.map((c) => c.name));
  if (!billColSet.has('token_number')) {
    db.exec('ALTER TABLE bills ADD COLUMN token_number TEXT');
  }

  // Backfill historical completed bills/sessions that predate token tracking
  const unnumberedBills = db
    .prepare('SELECT id, session_id, counter_number, created_at FROM bills WHERE token_number IS NULL ORDER BY id ASC')
    .all() as Array<{ id: number; session_id: number; counter_number: string; created_at: string }>;

  if (unnumberedBills.length > 0) {
    let nextSeq = parseNextTokenSequence(
      (
        db
          .prepare('SELECT token_number FROM bills WHERE token_number IS NOT NULL')
          .all() as Array<{ token_number: string | null }>
      ).map((r) => r.token_number),
    );
    const updBill = db.prepare('UPDATE bills SET token_number = ? WHERE id = ?');
    const updSess = db.prepare(
      `UPDATE shopping_sessions
       SET token_number = COALESCE(token_number, ?),
           assigned_counter = COALESCE(assigned_counter, ?),
           token_issued_at = COALESCE(token_issued_at, ?)
       WHERE id = ?`,
    );
    for (const b of unnumberedBills) {
      const token = formatLiveTokenNumber(nextSeq);
      nextSeq += 1;
      updBill.run(token, b.id);
      updSess.run(token, b.counter_number, b.created_at, b.session_id);
    }
  }
}

seedDatabaseIfEmpty();
migrateSeedPricesToInrIfNeeded();
migrateLiveTokenColumnsIfNeeded();
