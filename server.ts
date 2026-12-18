import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  db,
  buildSessionPayload,
  chooseBalancedCounter,
  getNextCode,
  getNextLiveTokenNumber,
  listLiveCounterBoard,
  listRecentActivityLogs,
  listTrolleysWithDetails,
  logActivity,
  mapBillRow,
  mapProductRow,
  mapUserRow,
} from './server/db.ts';
import { hashPassword, isValidProductImageUrl, signToken, verifyPassword, verifyToken } from './server/auth.ts';
import {
  calculateCartTotals,
  normalizeBarcode,
  parseTrolleyCode,
  roundCurrency,
  summarizeCounterAndPayment,
  validateSignupFields,
} from './src/shared/cartLogic.ts';
import type {
  AuthUser,
  BillItemSnapshot,
  RealtimeEventPayload,
  UserRole,
} from './src/shared/types.ts';

interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

interface RealtimeClient {
  ws: WebSocket;
  userId: number;
  role: UserRole;
}

const realtimeClients = new Set<RealtimeClient>();

function broadcastMallEvent(event: RealtimeEventPayload, targetCustomerId?: number): void {
  const serialized = JSON.stringify(event);
  for (const client of realtimeClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (
      event.type !== 'sync:catalog' &&
      client.role === 'customer' &&
      targetCustomerId !== undefined &&
      client.userId !== targetCustomerId
    ) {
      continue;
    }
    try {
      client.ws.send(serialized);
    } catch {
      // Ignore transient socket send failures
    }
  }
}

const VALID_ROLES: ReadonlySet<string> = new Set(['customer', 'manager', 'shopkeeper']);

function isRole(value: string): value is UserRole {
  return VALID_ROLES.has(value);
}

function asBodyObject(body: unknown): Record<string, unknown> {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

function parsePositiveId(raw: string | undefined): number | null {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) as
    | Record<string, unknown>
    | undefined;
  if (!userRow) {
    res.status(401).json({ error: 'Account no longer exists.' });
    return;
  }
  if (Number(userRow.is_active) !== 1) {
    res.status(403).json({ error: 'This account has been deactivated by the manager.' });
    return;
  }

  req.authUser = mapUserRow(userRow);
  next();
}

function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Access denied. ${allowedRoles.join(' or ')} permissions required.`,
      });
      return;
    }
    next();
  };
}

async function startServer(): Promise<void> {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '3mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // ---------------------------------------------------------------------------
  // Role-Separated Authentication Routes
  // ---------------------------------------------------------------------------
  app.post('/api/auth/:role/signup', (req, res) => {
    const role = req.params.role;
    if (!isRole(role)) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }

    const body = asBodyObject(req.body);
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const mobile = String(body.mobile ?? '').trim();
    const password = String(body.password ?? '');
    const confirmPassword = String(body.confirmPassword ?? '');

    const validationError = validateSignupFields({
      role,
      name,
      email,
      mobile,
      password,
      confirmPassword,
    });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const existing = db.prepare('SELECT id, role FROM users WHERE LOWER(email) = LOWER(?)').get(email) as
      | { id: number; role: string }
      | undefined;
    if (existing) {
      res.status(409).json({
        error: `An account with this email already exists (${existing.role} portal). Please sign in instead.`,
      });
      return;
    }

    const prefix = role === 'customer' ? 'CUS' : role === 'manager' ? 'MGR' : 'SHP';
    const userCode = getNextCode(prefix, 'users', 'user_code');
    const { hash, salt } = hashPassword(password);
    const now = new Date().toISOString();
    const counterNumber = role === 'shopkeeper' ? 'Counter 03' : null;

    const result = db
      .prepare(
        `INSERT INTO users (user_code, role, name, email, mobile, password_hash, salt, is_active, counter_number, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?)`,
      )
      .run(userCode, role, name, email, mobile, hash, salt, counterNumber, now);

    const userId = Number(result.lastInsertRowid);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    const user = mapUserRow(userRow);
    const token = signToken(user.id, user.role);

    logActivity(user.id, user.name, user.role, 'Account Created', `Registered via ${role} portal`);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/:role/login', (req, res) => {
    const role = req.params.role;
    if (!isRole(role)) {
      res.status(400).json({ error: 'Invalid login portal.' });
      return;
    }

    const body = asBodyObject(req.body);
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(email) as
      | Record<string, unknown>
      | undefined;

    if (!userRow) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (String(userRow.role) !== role) {
      res.status(403).json({
        error: `This account is registered under the ${String(userRow.role)} portal. Please use ${String(userRow.role)} Login.`,
      });
      return;
    }

    if (Number(userRow.is_active) !== 1) {
      res.status(403).json({
        error: 'Your account is currently deactivated. Please contact the Mall Manager.',
      });
      return;
    }

    const valid = verifyPassword(password, String(userRow.salt), String(userRow.password_hash));
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = mapUserRow(userRow);
    const token = signToken(user.id, user.role);
    logActivity(user.id, user.name, user.role, 'Signed In', `Logged into ${role} workspace`);
    res.json({ token, user });
  });

  app.post('/api/auth/:role/demo', (req, res) => {
    const role = req.params.role;
    if (!isRole(role)) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE role = ? AND is_demo = 1 AND is_active = 1 LIMIT 1')
      .get(role) as Record<string, unknown> | undefined;

    if (!userRow) {
      res.status(404).json({ error: `Demo account for ${role} is unavailable.` });
      return;
    }

    const user = mapUserRow(userRow);
    const token = signToken(user.id, user.role);
    res.json({ token, user });
  });

  app.post('/api/auth/:role/forgot-password', (req, res) => {
    const role = req.params.role;
    if (!isRole(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }

    const body = asBodyObject(req.body);
    const email = String(body.email ?? '').trim().toLowerCase();
    const mobile = String(body.mobile ?? '').replace(/\D/g, '');
    const newPassword = String(body.newPassword ?? '');
    const confirmPassword = String(body.confirmPassword ?? '');

    if (!email || !mobile) {
      res.status(400).json({ error: 'Registered email and mobile number are required.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New passwords do not match.' });
      return;
    }

    const userRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) AND role = ?').get(email, role) as
      | Record<string, unknown>
      | undefined;

    if (!userRow) {
      res.status(404).json({ error: `No ${role} account found for that email.` });
      return;
    }

    const storedDigits = String(userRow.mobile).replace(/\D/g, '');
    if (storedDigits !== mobile) {
      res.status(403).json({ error: 'Mobile number does not match our records for this account.' });
      return;
    }

    const { hash, salt } = hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?').run(hash, salt, Number(userRow.id));

    res.json({ message: 'Password updated successfully. You can now sign in with your new password.' });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // ---------------------------------------------------------------------------
  // Shared Catalog & Trolley Lookup (All authenticated roles)
  // ---------------------------------------------------------------------------
  app.get('/api/products', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT * FROM products ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    res.json({ products: rows.map(mapProductRow) });
  });

  app.get('/api/products/barcode/:barcode', requireAuth, (req, res) => {
    const barcode = normalizeBarcode(req.params.barcode ?? '');
    if (!barcode) {
      res.status(400).json({ error: 'Barcode is required.' });
      return;
    }
    const row = db.prepare('SELECT * FROM products WHERE barcode = ?').get(barcode) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: `No product found for barcode ${barcode}.` });
      return;
    }
    res.json({ product: mapProductRow(row) });
  });

  app.get('/api/trolleys', requireAuth, (_req, res) => {
    res.json({ trolleys: listTrolleysWithDetails() });
  });

  app.get('/api/counters/live', requireAuth, (_req, res) => {
    res.json({ counters: listLiveCounterBoard() });
  });

  // ---------------------------------------------------------------------------
  // Customer Routes
  // ---------------------------------------------------------------------------
  app.patch('/api/customer/profile', requireAuth, requireRole('customer'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const body = asBodyObject(req.body);
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const mobile = String(body.mobile ?? '').trim();

    if (name.length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const digits = mobile.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      res.status(400).json({ error: 'Mobile number must be 10 to 15 digits.' });
      return;
    }

    const conflict = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?')
      .get(email, user.id) as { id: number } | undefined;
    if (conflict) {
      res.status(409).json({ error: 'That email address is already used by another account.' });
      return;
    }

    db.prepare('UPDATE users SET name = ?, email = ?, mobile = ? WHERE id = ?').run(name, email, mobile, user.id);
    const updatedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as Record<string, unknown>;
    res.json({ user: mapUserRow(updatedRow) });
  });

  app.get('/api/customer/session', requireAuth, requireRole('customer'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const activeRow = db
      .prepare(
        `SELECT * FROM shopping_sessions
         WHERE customer_id = ? AND status != 'completed'
         ORDER BY id DESC LIMIT 1`,
      )
      .get(user.id) as Record<string, unknown> | undefined;

    if (!activeRow) {
      res.json({ session: null, counterBoard: listLiveCounterBoard() });
      return;
    }

    res.json({ session: buildSessionPayload(activeRow), counterBoard: listLiveCounterBoard() });
  });

  app.post('/api/customer/trolley/connect', requireAuth, requireRole('customer'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const rawCode = String(asBodyObject(req.body).trolleyCode ?? '');
    const trolleyNumber = parseTrolleyCode(rawCode);

    if (!trolleyNumber) {
      res.status(400).json({ error: 'Please scan or enter a valid trolley QR code.' });
      return;
    }

    const now = new Date().toISOString();
    let sessionId = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      const trolley = db.prepare('SELECT * FROM trolleys WHERE UPPER(trolley_number) = UPPER(?)').get(trolleyNumber) as
        | Record<string, unknown>
        | undefined;
      if (!trolley) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: `Trolley "${trolleyNumber}" was not found in the mall registry.` });
        return;
      }

      const existingSession = db
        .prepare(
          `SELECT * FROM shopping_sessions
           WHERE customer_id = ? AND status != 'completed'
           ORDER BY id DESC LIMIT 1`,
        )
        .get(user.id) as Record<string, unknown> | undefined;

      if (existingSession) {
        if (Number(existingSession.trolley_id) === Number(trolley.id)) {
          db.exec('COMMIT');
          res.json({ session: buildSessionPayload(existingSession) });
          return;
        }
        db.exec('ROLLBACK');
        res.status(409).json({
          error: `You are already connected to ${String(existingSession.trolley_number)}. Complete or disconnect your current trolley first.`,
        });
        return;
      }

      if (String(trolley.status) !== 'available' || trolley.active_session_id) {
        db.exec('ROLLBACK');
        res.status(409).json({
          error: `Trolley ${String(trolley.trolley_number)} is currently in use by another shopper.`,
        });
        return;
      }

      const sessionCode = getNextCode('SES', 'shopping_sessions', 'session_code');
      const sesRes = db
        .prepare(
          `INSERT INTO shopping_sessions (session_code, customer_id, trolley_id, trolley_number, status, created_at)
           VALUES (?, ?, ?, ?, 'shopping', ?)`,
        )
        .run(sessionCode, user.id, Number(trolley.id), String(trolley.trolley_number), now);

      sessionId = Number(sesRes.lastInsertRowid);
      db.prepare(
        `UPDATE trolleys SET status = 'active', active_session_id = ?, updated_at = ? WHERE id = ?`,
      ).run(sessionId, now, Number(trolley.id));

      db.exec('COMMIT');
      const createdRow = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as Record<string, unknown>;
      const sessionPayload = buildSessionPayload(createdRow);
      logActivity(user.id, user.name, 'customer', 'Trolley Connected', `Linked ${String(trolley.trolley_number)}`);
      broadcastMallEvent(
        {
          type: 'sync:cart',
          timestamp: now,
          payload: {
            action: 'trolley_connected',
            customerId: user.id,
            trolleyNumber: sessionPayload.trolleyNumber,
            session: sessionPayload,
            counterBoard: listLiveCounterBoard(),
          },
        },
        user.id,
      );
      res.status(201).json({ session: sessionPayload });
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error if transaction already closed
      }
      throw err;
    }
  });

  const handleCustomerRemoveTrolley = (req: AuthenticatedRequest, res: express.Response) => {
    const user = req.authUser!;
    const activeRow = db
      .prepare(
        `SELECT s.*, t.trolley_number
         FROM shopping_sessions s
         JOIN trolleys t ON t.id = s.trolley_id
         WHERE s.customer_id = ? AND s.status != 'completed'
         ORDER BY s.id DESC LIMIT 1`,
      )
      .get(user.id) as Record<string, unknown> | undefined;

    if (!activeRow) {
      res.json({ session: null });
      return;
    }

    const trolleyNumber = String(activeRow.trolley_number);
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`DELETE FROM cart_items WHERE session_id = ?`).run(Number(activeRow.id));
      db.prepare(`UPDATE trolleys SET status = 'available', active_session_id = NULL, updated_at = ? WHERE id = ?`).run(
        now,
        Number(activeRow.trolley_id),
      );
      db.prepare(`DELETE FROM shopping_sessions WHERE id = ?`).run(Number(activeRow.id));
      db.exec('COMMIT');
      logActivity(user.id, user.name, 'customer', 'Trolley Removed', `Released ${trolleyNumber}`);
      broadcastMallEvent(
        {
          type: 'sync:cart',
          timestamp: now,
          payload: {
            action: 'trolley_removed',
            customerId: user.id,
            trolleyNumber,
            session: null,
            counterBoard: listLiveCounterBoard(),
          },
        },
        user.id,
      );
      res.json({ session: null, releasedTrolleyNumber: trolleyNumber });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };

  app.post('/api/customer/trolley/disconnect', requireAuth, requireRole('customer'), handleCustomerRemoveTrolley);
  app.delete('/api/customer/trolley', requireAuth, requireRole('customer'), handleCustomerRemoveTrolley);

  app.post('/api/customer/cart/scan', requireAuth, requireRole('customer'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const barcode = normalizeBarcode(String(asBodyObject(req.body).barcode ?? ''));

    if (!barcode) {
      res.status(400).json({ error: 'Please scan or enter a product barcode.' });
      return;
    }

    const activeRow = db
      .prepare(
        `SELECT * FROM shopping_sessions
         WHERE customer_id = ? AND status != 'completed'
         ORDER BY id DESC LIMIT 1`,
      )
      .get(user.id) as Record<string, unknown> | undefined;

    if (!activeRow) {
      res.status(400).json({ error: 'Connect a trolley QR code before scanning products.' });
      return;
    }

    const product = db.prepare('SELECT * FROM products WHERE barcode = ?').get(barcode) as
      | Record<string, unknown>
      | undefined;

    if (!product) {
      res.status(404).json({ error: `Barcode "${barcode}" is not registered in mall inventory.` });
      return;
    }

    const stock = Number(product.stock);
    if (stock <= 0) {
      res.status(409).json({ error: `${String(product.name)} is currently out of stock.` });
      return;
    }

    const sessionId = Number(activeRow.id);
    const productId = Number(product.id);
    const existingItem = db
      .prepare('SELECT * FROM cart_items WHERE session_id = ? AND product_id = ?')
      .get(sessionId, productId) as { id: number; quantity: number } | undefined;

    if (existingItem) {
      const nextQty = Number(existingItem.quantity) + 1;
      if (nextQty > stock) {
        res.status(409).json({ error: `Only ${stock} units of ${String(product.name)} available.` });
        return;
      }
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(nextQty, existingItem.id);
    } else {
      db.prepare('INSERT INTO cart_items (session_id, product_id, quantity) VALUES (?, ?, 1)').run(
        sessionId,
        productId,
      );
    }

    // Re-open shopping status if customer adds more items after clicking Ready or after Verification
    if (String(activeRow.status) === 'ready_for_billing' || String(activeRow.status) === 'verified') {
      db.prepare(
        `UPDATE shopping_sessions SET status = 'shopping', verified_by_shopkeeper_id = NULL, verified_at = NULL WHERE id = ?`,
      ).run(sessionId);
      db.prepare(`UPDATE trolleys SET status = 'active' WHERE id = ?`).run(Number(activeRow.trolley_id));
    }

    const updatedSession = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as Record<
      string,
      unknown
    >;
    const scannedProduct = mapProductRow(product);
    const sessionPayload = buildSessionPayload(updatedSession);
    broadcastMallEvent(
      {
        type: 'sync:cart',
        timestamp: new Date().toISOString(),
        payload: {
          action: 'item_scanned',
          customerId: user.id,
          trolleyNumber: sessionPayload.trolleyNumber,
          productName: scannedProduct.name,
          quantity: sessionPayload.items.find((i) => i.productId === productId)?.quantity ?? 1,
          session: sessionPayload,
          counterBoard: listLiveCounterBoard(),
        },
      },
      user.id,
    );
    res.json({
      scannedProduct,
      session: sessionPayload,
    });
  });

  app.patch(
    '/api/customer/cart/item/:productId',
    requireAuth,
    requireRole('customer'),
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const productId = parsePositiveId(req.params.productId);
      const quantity = Math.floor(Number(asBodyObject(req.body).quantity));

      if (!productId || !Number.isFinite(quantity)) {
        res.status(400).json({ error: 'Valid productId and quantity are required.' });
        return;
      }

      const activeRow = db
        .prepare(
          `SELECT * FROM shopping_sessions
           WHERE customer_id = ? AND status != 'completed'
           ORDER BY id DESC LIMIT 1`,
        )
        .get(user.id) as Record<string, unknown> | undefined;

      if (!activeRow) {
        res.status(400).json({ error: 'No active shopping session found.' });
        return;
      }

      const sessionId = Number(activeRow.id);
      const prodMeta = db.prepare('SELECT stock, name FROM products WHERE id = ?').get(productId) as
        | { stock: number; name: string }
        | undefined;
      if (quantity <= 0) {
        db.prepare('DELETE FROM cart_items WHERE session_id = ? AND product_id = ?').run(sessionId, productId);
      } else {
        if (!prodMeta) {
          res.status(404).json({ error: 'Product not found.' });
          return;
        }
        if (quantity > Number(prodMeta.stock)) {
          res.status(409).json({ error: `Only ${Number(prodMeta.stock)} units of ${prodMeta.name} available.` });
          return;
        }
        db.prepare('UPDATE cart_items SET quantity = ? WHERE session_id = ? AND product_id = ?').run(
          quantity,
          sessionId,
          productId,
        );
      }

      const remaining = db.prepare('SELECT COUNT(*) AS cnt FROM cart_items WHERE session_id = ?').get(sessionId) as {
        cnt: number;
      };
      if (
        String(activeRow.status) === 'verified' ||
        (String(activeRow.status) === 'ready_for_billing' && Number(remaining.cnt) === 0)
      ) {
        db.prepare(
          `UPDATE shopping_sessions SET status = 'shopping', verified_by_shopkeeper_id = NULL, verified_at = NULL WHERE id = ?`,
        ).run(sessionId);
        db.prepare(`UPDATE trolleys SET status = 'active' WHERE id = ?`).run(Number(activeRow.trolley_id));
      }

      const updatedSession = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as Record<
        string,
        unknown
      >;
      const sessionPayload = buildSessionPayload(updatedSession);
      broadcastMallEvent(
        {
          type: 'sync:cart',
          timestamp: new Date().toISOString(),
          payload: {
            action: quantity <= 0 ? 'item_removed' : 'item_updated',
            customerId: user.id,
            trolleyNumber: sessionPayload.trolleyNumber,
            productName: prodMeta?.name,
            quantity: Math.max(0, quantity),
            session: sessionPayload,
            counterBoard: listLiveCounterBoard(),
          },
        },
        user.id,
      );
      res.json({ session: sessionPayload });
    },
  );

  app.delete(
    '/api/customer/cart/item/:productId',
    requireAuth,
    requireRole('customer'),
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const productId = parsePositiveId(req.params.productId);
      if (!productId) {
        res.status(400).json({ error: 'Valid productId is required.' });
        return;
      }

      const activeRow = db
        .prepare(
          `SELECT * FROM shopping_sessions
           WHERE customer_id = ? AND status != 'completed'
           ORDER BY id DESC LIMIT 1`,
        )
        .get(user.id) as Record<string, unknown> | undefined;

      if (!activeRow) {
        res.status(400).json({ error: 'No active shopping session found.' });
        return;
      }

      const sessionId = Number(activeRow.id);
      const prodMeta = db.prepare('SELECT name FROM products WHERE id = ?').get(productId) as
        | { name: string }
        | undefined;
      db.prepare('DELETE FROM cart_items WHERE session_id = ? AND product_id = ?').run(sessionId, productId);

      const remaining = db.prepare('SELECT COUNT(*) AS cnt FROM cart_items WHERE session_id = ?').get(sessionId) as {
        cnt: number;
      };
      if (
        String(activeRow.status) === 'verified' ||
        (String(activeRow.status) === 'ready_for_billing' && Number(remaining.cnt) === 0)
      ) {
        db.prepare(
          `UPDATE shopping_sessions SET status = 'shopping', verified_by_shopkeeper_id = NULL, verified_at = NULL WHERE id = ?`,
        ).run(sessionId);
        db.prepare(`UPDATE trolleys SET status = 'active' WHERE id = ?`).run(Number(activeRow.trolley_id));
      }

      const updatedSession = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as Record<
        string,
        unknown
      >;
      const sessionPayload = buildSessionPayload(updatedSession);
      broadcastMallEvent(
        {
          type: 'sync:cart',
          timestamp: new Date().toISOString(),
          payload: {
            action: 'item_removed',
            customerId: user.id,
            trolleyNumber: sessionPayload.trolleyNumber,
            productName: prodMeta?.name,
            quantity: 0,
            session: sessionPayload,
            counterBoard: listLiveCounterBoard(),
          },
        },
        user.id,
      );
      res.json({ session: sessionPayload });
    },
  );

  app.post('/api/customer/session/ready', requireAuth, requireRole('customer'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const activeRow = db
      .prepare(
        `SELECT * FROM shopping_sessions
         WHERE customer_id = ? AND status != 'completed'
         ORDER BY id DESC LIMIT 1`,
      )
      .get(user.id) as Record<string, unknown> | undefined;

    if (!activeRow) {
      res.status(400).json({ error: 'No active shopping session to send to billing.' });
      return;
    }

    const sessionId = Number(activeRow.id);
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM cart_items WHERE session_id = ?').get(sessionId) as {
      cnt: number;
    };
    if (Number(countRow.cnt) === 0) {
      res.status(400).json({ error: 'Scan at least one item before heading to the billing counter.' });
      return;
    }

    const now = new Date().toISOString();
    const tokenNumber = activeRow.token_number ? String(activeRow.token_number) : getNextLiveTokenNumber();
    const assignedCounter = activeRow.assigned_counter ? String(activeRow.assigned_counter) : chooseBalancedCounter();
    const tokenIssuedAt = activeRow.token_issued_at ? String(activeRow.token_issued_at) : now;

    db.prepare(
      `UPDATE shopping_sessions
       SET status = 'ready_for_billing',
           token_number = ?,
           assigned_counter = ?,
           token_issued_at = ?
       WHERE id = ?`,
    ).run(tokenNumber, assignedCounter, tokenIssuedAt, sessionId);
    db.prepare(`UPDATE trolleys SET status = 'billing', updated_at = ? WHERE id = ?`).run(
      now,
      Number(activeRow.trolley_id),
    );

    const updatedSession = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as Record<
      string,
      unknown
    >;
    const sessionPayload = buildSessionPayload(updatedSession);
    const counterBoard = listLiveCounterBoard();
    logActivity(
      user.id,
      user.name,
      'customer',
      'Live Token Issued',
      `Issued ${tokenNumber} (${String(activeRow.trolley_number)}) for ${assignedCounter}`,
    );
    broadcastMallEvent(
      {
        type: 'sync:cart',
        timestamp: now,
        payload: {
          action: 'ready_for_billing',
          customerId: user.id,
          trolleyNumber: sessionPayload.trolleyNumber,
          session: sessionPayload,
          counterBoard,
        },
      },
      user.id,
    );
    res.json({ session: sessionPayload, counterBoard });
  });

  app.get('/api/customer/history', requireAuth, requireRole('customer'), (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const bills = db
      .prepare('SELECT * FROM bills WHERE customer_id = ? ORDER BY id DESC')
      .all(user.id) as Array<Record<string, unknown>>;

    res.json({ history: bills.map(mapBillRow) });
  });

  // ---------------------------------------------------------------------------
  // Shopkeeper Routes (Also accessible by Manager per administrative requirement)
  // ---------------------------------------------------------------------------
  app.get(
    '/api/shopkeeper/overview',
    requireAuth,
    requireRole('shopkeeper', 'manager'),
    (_req: AuthenticatedRequest, res) => {
      const trolleys = listTrolleysWithDetails();
      const pendingRows = db
        .prepare(
          `SELECT * FROM shopping_sessions
           WHERE status IN ('shopping', 'ready_for_billing', 'verified')
           ORDER BY
             CASE status WHEN 'verified' THEN 1 WHEN 'ready_for_billing' THEN 2 ELSE 3 END,
             CASE WHEN called_at IS NOT NULL THEN 1 ELSE 2 END,
             COALESCE(token_issued_at, created_at) ASC,
             id DESC`,
        )
        .all() as Array<Record<string, unknown>>;

      const completedRows = db.prepare('SELECT * FROM bills ORDER BY id DESC LIMIT 100').all() as Array<
        Record<string, unknown>
      >;

      res.json({
        trolleys,
        activeSessions: pendingRows.map(buildSessionPayload),
        completedBills: completedRows.map(mapBillRow),
        counterBoard: listLiveCounterBoard(),
      });
    },
  );

  app.post(
    '/api/shopkeeper/counter/call-next',
    requireAuth,
    requireRole('shopkeeper', 'manager'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const actorCounter = actor.counterNumber ?? (actor.role === 'manager' ? 'Manager Desk' : 'Counter 01');

      const nextRow =
        (db
          .prepare(
            `SELECT * FROM shopping_sessions
             WHERE status = 'ready_for_billing'
               AND called_at IS NULL
               AND COALESCE(assigned_counter, ?) = ?
             ORDER BY COALESCE(token_issued_at, created_at) ASC, id ASC
             LIMIT 1`,
          )
          .get(actorCounter, actorCounter) as Record<string, unknown> | undefined) ??
        (db
          .prepare(
            `SELECT * FROM shopping_sessions
             WHERE status = 'ready_for_billing'
               AND called_at IS NULL
             ORDER BY COALESCE(token_issued_at, created_at) ASC, id ASC
             LIMIT 1`,
          )
          .get() as Record<string, unknown> | undefined) ??
        (db
          .prepare(
            `SELECT * FROM shopping_sessions
             WHERE status = 'ready_for_billing'
               AND COALESCE(assigned_counter, ?) = ?
             ORDER BY COALESCE(called_at, token_issued_at, created_at) ASC, id ASC
             LIMIT 1`,
          )
          .get(actorCounter, actorCounter) as Record<string, unknown> | undefined) ??
        (db
          .prepare(
            `SELECT * FROM shopping_sessions
             WHERE status = 'ready_for_billing'
             ORDER BY COALESCE(called_at, token_issued_at, created_at) ASC, id ASC
             LIMIT 1`,
          )
          .get() as Record<string, unknown> | undefined);

      if (!nextRow) {
        res.status(404).json({ error: 'No waiting customer tokens in the billing queue right now.' });
        return;
      }

      const now = new Date().toISOString();
      const sessionId = Number(nextRow.id);
      const tokenNumber = nextRow.token_number ? String(nextRow.token_number) : getNextLiveTokenNumber();
      const tokenIssuedAt = nextRow.token_issued_at ? String(nextRow.token_issued_at) : now;

      db.prepare(
        `UPDATE shopping_sessions
         SET token_number = ?,
             assigned_counter = ?,
             token_issued_at = ?,
             called_at = ?
         WHERE id = ?`,
      ).run(tokenNumber, actorCounter, tokenIssuedAt, now, sessionId);

      const updated = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as Record<
        string,
        unknown
      >;
      const payload = buildSessionPayload(updated);
      const counterBoard = listLiveCounterBoard();
      logActivity(
        actor.id,
        actor.name,
        actor.role,
        'Token Called',
        `Called ${tokenNumber} (${payload.trolleyNumber}) to ${actorCounter}`,
      );
      broadcastMallEvent(
        {
          type: 'sync:counter',
          timestamp: now,
          payload: {
            action: 'token_called',
            customerId: payload.customerId,
            trolleyNumber: payload.trolleyNumber,
            tokenNumber: payload.tokenNumber,
            session: payload,
            counterBoard,
          },
        },
        payload.customerId,
      );
      res.json({ session: payload, counterBoard });
    },
  );

  app.get(
    '/api/shopkeeper/trolley/:trolleyCode',
    requireAuth,
    requireRole('shopkeeper', 'manager'),
    (req: AuthenticatedRequest, res) => {
      const trolleyNumber = parseTrolleyCode(req.params.trolleyCode ?? '');
      if (!trolleyNumber) {
        res.status(400).json({ error: 'Please provide a valid trolley number or QR payload.' });
        return;
      }

      const trolley = db
        .prepare('SELECT * FROM trolleys WHERE UPPER(trolley_number) = UPPER(?)')
        .get(trolleyNumber) as Record<string, unknown> | undefined;
      if (!trolley) {
        res.status(404).json({ error: `Trolley "${trolleyNumber}" not found.` });
        return;
      }

      if (!trolley.active_session_id) {
        res.json({
          trolley: {
            id: Number(trolley.id),
            trolleyNumber: String(trolley.trolley_number),
            qrPayload: String(trolley.qr_payload),
            status: String(trolley.status),
          },
          session: null,
        });
        return;
      }

      const sessionRow = db
        .prepare('SELECT * FROM shopping_sessions WHERE id = ?')
        .get(Number(trolley.active_session_id)) as Record<string, unknown> | undefined;

      res.json({
        trolley: {
          id: Number(trolley.id),
          trolleyNumber: String(trolley.trolley_number),
          qrPayload: String(trolley.qr_payload),
          status: String(trolley.status),
        },
        session: sessionRow ? buildSessionPayload(sessionRow) : null,
      });
    },
  );

  app.post(
    '/api/shopkeeper/session/:sessionId/verify',
    requireAuth,
    requireRole('shopkeeper', 'manager'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const sessionId = parsePositiveId(req.params.sessionId);
      if (!sessionId) {
        res.status(400).json({ error: 'Valid shopping session ID is required.' });
        return;
      }

      const sessionRow = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as
        | Record<string, unknown>
        | undefined;
      if (!sessionRow) {
        res.status(404).json({ error: 'Shopping session not found.' });
        return;
      }
      if (String(sessionRow.status) === 'completed') {
        res.status(409).json({ error: 'This session has already been billed and completed.' });
        return;
      }

      const session = buildSessionPayload(sessionRow);
      if (session.items.length === 0) {
        res.status(400).json({ error: 'Cannot verify an empty cart.' });
        return;
      }

      const now = new Date().toISOString();
      const actorCounter = actor.counterNumber ?? (actor.role === 'manager' ? 'Manager Desk' : 'Counter 01');
      const tokenNumber = session.tokenNumber ?? getNextLiveTokenNumber();
      const tokenIssuedAt = session.tokenIssuedAt ?? now;

      db.prepare(
        `UPDATE shopping_sessions
         SET status = 'verified',
             token_number = ?,
             assigned_counter = ?,
             token_issued_at = ?,
             called_at = COALESCE(called_at, ?),
             verified_by_shopkeeper_id = ?,
             verified_at = ?
         WHERE id = ?`,
      ).run(tokenNumber, actorCounter, tokenIssuedAt, now, actor.id, now, sessionId);

      db.prepare(`UPDATE trolleys SET status = 'billing', updated_at = ? WHERE id = ?`).run(
        now,
        Number(sessionRow.trolley_id),
      );

      logActivity(
        actor.id,
        actor.name,
        actor.role,
        'Cart Verified',
        `Verified ${tokenNumber} · ${session.totals.itemCount} items in ${session.trolleyNumber}`,
      );

      const updated = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as Record<
        string,
        unknown
      >;
      const sessionPayload = buildSessionPayload(updated);
      const counterBoard = listLiveCounterBoard();
      broadcastMallEvent(
        {
          type: 'sync:counter',
          timestamp: now,
          payload: {
            action: 'session_verified',
            customerId: sessionPayload.customerId,
            trolleyNumber: sessionPayload.trolleyNumber,
            tokenNumber: sessionPayload.tokenNumber,
            session: sessionPayload,
            counterBoard,
          },
        },
        sessionPayload.customerId,
      );
      res.json({ session: sessionPayload, counterBoard });
    },
  );

  app.post(
    '/api/shopkeeper/session/:sessionId/checkout',
    requireAuth,
    requireRole('shopkeeper', 'manager'),
    (req: AuthenticatedRequest, res) => {
      const actor = req.authUser!;
      const sessionId = parsePositiveId(req.params.sessionId);
      if (!sessionId) {
        res.status(400).json({ error: 'Valid shopping session ID is required.' });
        return;
      }
      const paymentMode = String(asBodyObject(req.body).paymentMode ?? 'Demo Cashless').trim();

      const now = new Date().toISOString();
      const counterNumber = actor.counterNumber ?? (actor.role === 'manager' ? 'Manager Desk' : 'Counter 01');

      db.exec('BEGIN IMMEDIATE');
      try {
        const sessionRow = db.prepare('SELECT * FROM shopping_sessions WHERE id = ?').get(sessionId) as
          | Record<string, unknown>
          | undefined;
        if (!sessionRow) {
          db.exec('ROLLBACK');
          res.status(404).json({ error: 'Shopping session not found.' });
          return;
        }
        if (String(sessionRow.status) === 'completed') {
          db.exec('ROLLBACK');
          res.status(409).json({ error: 'Bill already generated for this session.' });
          return;
        }

        const session = buildSessionPayload(sessionRow);
        if (session.items.length === 0) {
          db.exec('ROLLBACK');
          res.status(400).json({ error: 'Cannot complete billing for an empty cart.' });
          return;
        }

        const billNumber = getNextCode('BILL-2026', 'bills', 'bill_number');
        const tokenNumber = session.tokenNumber ?? getNextLiveTokenNumber();
        const tokenIssuedAt = session.tokenIssuedAt ?? now;
        for (const item of session.items) {
          const liveProduct = db.prepare('SELECT stock, name FROM products WHERE id = ?').get(item.productId) as
            | { stock: number; name: string }
            | undefined;
          if (!liveProduct || Number(liveProduct.stock) < item.quantity) {
            db.exec('ROLLBACK');
            res.status(409).json({
              error: `Insufficient stock for ${item.productName}. Available: ${liveProduct?.stock ?? 0}.`,
            });
            return;
          }
          db.prepare('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?').run(
            item.quantity,
            now,
            item.productId,
          );
        }

        const snapshotItems: BillItemSnapshot[] = session.items.map((i) => ({
          productId: i.productId,
          productCode: i.productCode,
          barcode: i.barcode,
          productName: i.productName,
          unitPrice: i.unitPrice,
          quantity: i.quantity,
          lineTotal: i.lineTotal,
        }));

        const totals = calculateCartTotals(snapshotItems);

        const billRes = db
          .prepare(
            `INSERT INTO bills (
              bill_number, session_id, token_number, trolley_number, customer_id, customer_name,
              shopkeeper_id, shopkeeper_name, counter_number, items_json,
              subtotal, tax_amount, total_amount, payment_mode, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            billNumber,
            sessionId,
            tokenNumber,
            session.trolleyNumber,
            session.customerId,
            session.customerName,
            actor.id,
            actor.name,
            counterNumber,
            JSON.stringify(snapshotItems),
            totals.subtotal,
            totals.taxAmount,
            totals.estimatedTotal,
            paymentMode || 'Demo Cashless',
            now,
          );

        db.prepare(
          `UPDATE shopping_sessions
           SET status = 'completed',
               token_number = COALESCE(token_number, ?),
               assigned_counter = COALESCE(assigned_counter, ?),
               token_issued_at = COALESCE(token_issued_at, ?),
               called_at = COALESCE(called_at, ?),
               verified_by_shopkeeper_id = COALESCE(verified_by_shopkeeper_id, ?),
               verified_at = COALESCE(verified_at, ?),
               completed_at = ?
           WHERE id = ?`,
        ).run(tokenNumber, counterNumber, tokenIssuedAt, now, actor.id, now, now, sessionId);

        db.prepare(
          `UPDATE trolleys SET status = 'available', active_session_id = NULL, updated_at = ? WHERE id = ?`,
        ).run(now, session.trolleyId);

        db.exec('COMMIT');

        logActivity(
          actor.id,
          actor.name,
          actor.role,
          'Bill Completed',
          `Generated ${billNumber} (${tokenNumber}) for ${session.trolleyNumber} (₹${totals.estimatedTotal.toFixed(2)})`,
        );

        const billRow = db.prepare('SELECT * FROM bills WHERE id = ?').get(Number(billRes.lastInsertRowid)) as Record<
          string,
          unknown
        >;
        const billPayload = mapBillRow(billRow);
        const counterBoard = listLiveCounterBoard();
        broadcastMallEvent(
          {
            type: 'sync:counter',
            timestamp: now,
            payload: {
              action: 'checkout_completed',
              customerId: session.customerId,
              trolleyNumber: session.trolleyNumber,
              tokenNumber,
              session: null,
              bill: billPayload,
              counterBoard,
            },
          },
          session.customerId,
        );
        res.status(201).json({ bill: billPayload, counterBoard });
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Manager-Only Administrative Routes
  // ---------------------------------------------------------------------------
  app.get('/api/manager/dashboard', requireAuth, requireRole('manager'), (_req, res) => {
    const productStats = db
      .prepare('SELECT COUNT(*) AS totalProducts, COALESCE(SUM(stock), 0) AS totalStockUnits FROM products')
      .get() as { totalProducts: number; totalStockUnits: number };

    const customerCount = db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'customer'`)
      .get() as { cnt: number };

    const shopkeeperStats = db
      .prepare(
        `SELECT COUNT(*) AS totalShopkeepers,
                COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS activeShopkeepers
         FROM users WHERE role = 'shopkeeper'`,
      )
      .get() as { totalShopkeepers: number; activeShopkeepers: number };

    const trolleyStats = db
      .prepare(
        `SELECT COUNT(*) AS totalTrolleys,
                COALESCE(SUM(CASE WHEN status != 'available' THEN 1 ELSE 0 END), 0) AS activeTrolleys
         FROM trolleys`,
      )
      .get() as { totalTrolleys: number; activeTrolleys: number };

    const salesStats = db
      .prepare('SELECT COALESCE(SUM(total_amount), 0) AS totalSales, COUNT(*) AS totalBills FROM bills')
      .get() as { totalSales: number; totalBills: number };

    const lowStockRows = db
      .prepare('SELECT * FROM products WHERE stock <= low_stock_threshold ORDER BY stock ASC')
      .all() as Array<Record<string, unknown>>;

    res.json({
      metrics: {
        totalProducts: Number(productStats.totalProducts),
        totalStockUnits: Number(productStats.totalStockUnits),
        totalCustomers: Number(customerCount.cnt),
        activeTrolleys: Number(trolleyStats.activeTrolleys),
        totalTrolleys: Number(trolleyStats.totalTrolleys),
        totalShopkeepers: Number(shopkeeperStats.totalShopkeepers),
        activeShopkeepers: Number(shopkeeperStats.activeShopkeepers),
        totalSales: roundCurrency(Number(salesStats.totalSales)),
        totalBills: Number(salesStats.totalBills),
        lowStockProducts: lowStockRows.map(mapProductRow),
      },
      counterBoard: listLiveCounterBoard(),
    });
  });

  app.post('/api/manager/products', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    const body = asBodyObject(req.body);
    const name = String(body.name ?? '').trim();
    const productCode = String(body.productCode ?? '').trim().toUpperCase() || getNextCode('PRD', 'products', 'product_code');
    const barcode = normalizeBarcode(String(body.barcode ?? ''));
    const category = String(body.category ?? '').trim() || 'General';
    const price = roundCurrency(Number(body.price));
    const stock = Math.floor(Number(body.stock));
    const parsedThreshold = Number(body.lowStockThreshold ?? 10);
    const lowStockThreshold = Number.isFinite(parsedThreshold) ? Math.max(1, Math.floor(parsedThreshold)) : 10;
    const imageUrl = String(body.imageUrl ?? 'svg:box').trim() || 'svg:box';

    if (name.length < 2) {
      res.status(400).json({ error: 'Product name must be at least 2 characters.' });
      return;
    }
    if (!barcode || barcode.length < 4) {
      res.status(400).json({ error: 'Barcode must be at least 4 characters.' });
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      res.status(400).json({ error: 'Price must be a valid positive number.' });
      return;
    }
    if (!Number.isFinite(stock) || stock < 0) {
      res.status(400).json({ error: 'Stock must be 0 or greater.' });
      return;
    }
    if (!isValidProductImageUrl(imageUrl)) {
      res.status(400).json({ error: 'Invalid product image format or file too large (max 2MB).' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM products WHERE barcode = ? OR UPPER(product_code) = UPPER(?)')
      .get(barcode, productCode) as { id: number } | undefined;
    if (dup) {
      res.status(409).json({ error: 'A product with this barcode or Product ID already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const result = db
      .prepare(
        `INSERT INTO products (product_code, barcode, name, category, price, stock, low_stock_threshold, image_url, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(productCode, barcode, name, category, price, stock, lowStockThreshold, imageUrl, now);

    const created = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<
      string,
      unknown
    >;
    logActivity(actor.id, actor.name, 'manager', 'Product Added', `Added ${name} (${barcode}) at ₹${price.toFixed(2)}`);
    broadcastMallEvent({
      type: 'sync:catalog',
      timestamp: now,
      payload: { action: 'product_created' },
    });
    res.status(201).json({ product: mapProductRow(created) });
  });

  app.put('/api/manager/products/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Valid product ID is required.' });
      return;
    }
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const body = asBodyObject(req.body);
    const name = String(body.name ?? existing.name).trim();
    const productCode = String(body.productCode ?? existing.product_code).trim().toUpperCase();
    const barcode = normalizeBarcode(String(body.barcode ?? existing.barcode));
    const category = String(body.category ?? existing.category).trim();
    const price = roundCurrency(Number(body.price ?? existing.price));
    const stock = Math.floor(Number(body.stock ?? existing.stock));
    const parsedThreshold = Number(body.lowStockThreshold ?? existing.low_stock_threshold);
    const lowStockThreshold = Number.isFinite(parsedThreshold)
      ? Math.max(1, Math.floor(parsedThreshold))
      : Number(existing.low_stock_threshold ?? 10);
    const imageUrl = String(body.imageUrl ?? existing.image_url).trim();

    if (name.length < 2 || !barcode || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
      res.status(400).json({ error: 'Please check product name, barcode, price, and stock values.' });
      return;
    }
    if (!isValidProductImageUrl(imageUrl)) {
      res.status(400).json({ error: 'Invalid product image format or file too large (max 2MB).' });
      return;
    }

    const conflict = db
      .prepare('SELECT id FROM products WHERE (barcode = ? OR UPPER(product_code) = UPPER(?)) AND id != ?')
      .get(barcode, productCode, id) as { id: number } | undefined;
    if (conflict) {
      res.status(409).json({ error: 'Another product already uses that barcode or Product ID.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE products
       SET product_code = ?, barcode = ?, name = ?, category = ?, price = ?, stock = ?, low_stock_threshold = ?, image_url = ?, updated_at = ?
       WHERE id = ?`,
    ).run(productCode, barcode, name, category, price, stock, lowStockThreshold, imageUrl, now, id);

    const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown>;
    logActivity(
      actor.id,
      actor.name,
      'manager',
      'Product Updated',
      `Updated ${name}: ₹${price.toFixed(2)}, stock ${stock}`,
    );
    broadcastMallEvent({
      type: 'sync:catalog',
      timestamp: now,
      payload: { action: 'product_updated' },
    });
    res.json({ product: mapProductRow(updated) });
  });

  app.delete('/api/manager/products/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Valid product ID is required.' });
      return;
    }
    const existing = db.prepare('SELECT name FROM products WHERE id = ?').get(id) as { name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    logActivity(actor.id, actor.name, 'manager', 'Product Deleted', `Removed ${existing.name}`);
    broadcastMallEvent({
      type: 'sync:catalog',
      timestamp: new Date().toISOString(),
      payload: { action: 'product_deleted' },
    });
    res.json({ deleted: true });
  });

  app.post('/api/manager/trolleys', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    const rawInput = parseTrolleyCode(String(asBodyObject(req.body).trolleyNumber ?? ''));
    if (rawInput && !/^[A-Z0-9-]{3,24}$/.test(rawInput)) {
      res.status(400).json({ error: 'Trolley number must be 3-24 alphanumeric characters or hyphens.' });
      return;
    }
    const trolleyNumber = rawInput || getNextCode('TRL', 'trolleys', 'trolley_number');

    const dup = db.prepare('SELECT id FROM trolleys WHERE UPPER(trolley_number) = UPPER(?)').get(trolleyNumber) as
      | { id: number }
      | undefined;
    if (dup) {
      res.status(409).json({ error: `Trolley ${trolleyNumber} already exists.` });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO trolleys (trolley_number, qr_payload, status, active_session_id, updated_at)
       VALUES (?, ?, 'available', NULL, ?)`,
    ).run(trolleyNumber, `SMARTMALL:TROLLEY:${trolleyNumber}`, now);

    logActivity(actor.id, actor.name, 'manager', 'Trolley Added', `Registered ${trolleyNumber}`);
    broadcastMallEvent({
      type: 'sync:catalog',
      timestamp: now,
      payload: { action: 'trolley_created' },
    });
    res.status(201).json({ trolleys: listTrolleysWithDetails() });
  });

  app.get('/api/manager/shopkeepers', requireAuth, requireRole('manager'), (_req, res) => {
    const rows = db
      .prepare(`SELECT * FROM users WHERE role = 'shopkeeper' ORDER BY id DESC`)
      .all() as Array<Record<string, unknown>>;

    res.json({
      shopkeepers: rows.map(mapUserRow),
      activityLogs: listRecentActivityLogs(40),
    });
  });

  app.post('/api/manager/shopkeepers', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    const body = asBodyObject(req.body);
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const mobile = String(body.mobile ?? '').trim();
    const password = String(body.password ?? '');
    const counterNumber = String(body.counterNumber ?? 'Counter 01').trim() || 'Counter 01';

    const validationError = validateSignupFields({
      role: 'shopkeeper',
      name,
      email,
      mobile,
      password,
      confirmPassword: password,
    });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(email) as
      | { id: number }
      | undefined;
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userCode = getNextCode('SHP', 'users', 'user_code');
    const { hash, salt } = hashPassword(password);
    const now = new Date().toISOString();

    const result = db
      .prepare(
        `INSERT INTO users (user_code, role, name, email, mobile, password_hash, salt, is_active, counter_number, is_demo, created_at)
         VALUES (?, 'shopkeeper', ?, ?, ?, ?, ?, 1, ?, 0, ?)`,
      )
      .run(userCode, name, email, mobile, hash, salt, counterNumber, now);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid)) as Record<
      string,
      unknown
    >;
    logActivity(actor.id, actor.name, 'manager', 'Shopkeeper Created', `Added ${name} (${counterNumber})`);
    res.status(201).json({ shopkeeper: mapUserRow(created) });
  });

  app.put('/api/manager/shopkeepers/:id', requireAuth, requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const actor = req.authUser!;
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Valid shopkeeper ID is required.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM users WHERE id = ? AND role = 'shopkeeper'`).get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Shopkeeper account not found.' });
      return;
    }

    const body = asBodyObject(req.body);
    const name = String(body.name ?? existing.name).trim();
    const email = String(body.email ?? existing.email).trim().toLowerCase();
    const mobile = String(body.mobile ?? existing.mobile).trim();
    const counterNumber = String(body.counterNumber ?? existing.counter_number ?? 'Counter 01').trim() || 'Counter 01';
    const isActive = body.isActive === undefined ? Number(existing.is_active) : body.isActive ? 1 : 0;

    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid name and email are required.' });
      return;
    }
    const mobileDigits = mobile.replace(/\D/g, '');
    if (mobileDigits.length < 10 || mobileDigits.length > 15) {
      res.status(400).json({ error: 'Mobile number must be 10 to 15 digits.' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?')
      .get(email, id) as { id: number } | undefined;
    if (dup) {
      res.status(409).json({ error: 'That email is already assigned to another user.' });
      return;
    }

    db.prepare(
      `UPDATE users SET name = ?, email = ?, mobile = ?, counter_number = ?, is_active = ? WHERE id = ?`,
    ).run(name, email, mobile, counterNumber, isActive, id);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>;
    logActivity(
      actor.id,
      actor.name,
      'manager',
      'Shopkeeper Updated',
      `${name} · ${counterNumber} · ${isActive ? 'Active' : 'Deactivated'}`,
    );
    broadcastMallEvent({
      type: 'sync:catalog',
      timestamp: new Date().toISOString(),
      payload: { action: 'shopkeeper_updated' },
    });
    res.json({ shopkeeper: mapUserRow(updated) });
  });

  app.get('/api/manager/reports', requireAuth, requireRole('manager'), (_req, res) => {
    const billRows = db.prepare('SELECT * FROM bills ORDER BY id DESC').all() as Array<Record<string, unknown>>;
    const bills = billRows.map(mapBillRow);

    const productMetaRows = db.prepare('SELECT product_code, category FROM products').all() as Array<{
      product_code: string;
      category: string;
    }>;
    const categoryByCode = new Map<string, string>(productMetaRows.map((p) => [p.product_code, p.category]));

    // Daily sales (last 7 days)
    const dailyMap = new Map<string, { revenue: number; bills: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { revenue: 0, bills: 0 });
    }

    // Weekly sales (last 4 weeks)
    const weeklyMap = new Map<string, { revenue: number; bills: number }>();
    for (let w = 3; w >= 0; w--) {
      weeklyMap.set(w === 0 ? 'This Week' : `${w}w Ago`, { revenue: 0, bills: 0 });
    }

    // Monthly sales (last 6 months)
    const monthlyMap = new Map<string, { revenue: number; bills: number }>();
    const now = new Date();
    for (let m = 5; m >= 0; m--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
      const key = d.toISOString().slice(0, 7);
      monthlyMap.set(key, { revenue: 0, bills: 0 });
    }

    const productMap = new Map<
      string,
      { productCode: string; productName: string; category: string; unitsSold: number; revenue: number }
    >();

    for (const bill of bills) {
      const dateStr = bill.createdAt.slice(0, 10);
      const dayEntry = dailyMap.get(dateStr);
      if (dayEntry) {
        dayEntry.revenue = roundCurrency(dayEntry.revenue + bill.totalAmount);
        dayEntry.bills += 1;
      }

      const ageDays = Math.floor((Date.now() - new Date(bill.createdAt).getTime()) / 86400_000);
      const weekIndex = Math.min(3, Math.max(0, Math.floor(ageDays / 7)));
      const weekLabel = weekIndex === 0 ? 'This Week' : `${weekIndex}w Ago`;
      const weekEntry = weeklyMap.get(weekLabel);
      if (weekEntry && ageDays <= 28) {
        weekEntry.revenue = roundCurrency(weekEntry.revenue + bill.totalAmount);
        weekEntry.bills += 1;
      }

      const monthStr = bill.createdAt.slice(0, 7);
      const monthEntry = monthlyMap.get(monthStr);
      if (monthEntry) {
        monthEntry.revenue = roundCurrency(monthEntry.revenue + bill.totalAmount);
        monthEntry.bills += 1;
      }

      for (const item of bill.items) {
        const existing = productMap.get(item.productCode) ?? {
          productCode: item.productCode,
          productName: item.productName,
          category: categoryByCode.get(item.productCode) ?? 'General',
          unitsSold: 0,
          revenue: 0,
        };
        existing.unitsSold += item.quantity;
        existing.revenue = roundCurrency(existing.revenue + item.lineTotal);
        productMap.set(item.productCode, existing);
      }
    }

    const sessionRows = db
      .prepare(
        `SELECT
          s.session_code,
          u.name AS customer_name,
          u.user_code AS customer_code,
          s.trolley_number,
          s.status,
          s.created_at,
          s.completed_at,
          b.total_amount AS billed_total,
          b.items_json AS billed_items
        FROM shopping_sessions s
        INNER JOIN users u ON u.id = s.customer_id
        LEFT JOIN bills b ON b.session_id = s.id
        ORDER BY s.id DESC
        LIMIT 50`,
      )
      .all() as Array<Record<string, unknown>>;

    const shoppingHistory = sessionRows.map((r) => {
      let itemCount = 0;
      let totalAmount = 0;
      if (r.billed_items) {
        try {
          const parsed = JSON.parse(String(r.billed_items)) as BillItemSnapshot[];
          itemCount = parsed.reduce((acc, i) => acc + i.quantity, 0);
          totalAmount = roundCurrency(Number(r.billed_total ?? 0));
        } catch {
          itemCount = 0;
        }
      }
      return {
        sessionCode: String(r.session_code),
        customerName: String(r.customer_name),
        customerCode: String(r.customer_code),
        trolleyNumber: String(r.trolley_number),
        status: String(r.status),
        itemCount,
        totalAmount,
        createdAt: String(r.created_at),
        completedAt: r.completed_at ? String(r.completed_at) : null,
      };
    });

    const breakdown = summarizeCounterAndPayment(bills);

    res.json({
      reports: {
        dailySales: Array.from(dailyMap.entries()).map(([label, v]) => ({ label: label.slice(5), ...v })),
        weeklySales: Array.from(weeklyMap.entries()).map(([label, v]) => ({ label, ...v })),
        monthlySales: Array.from(monthlyMap.entries()).map(([label, v]) => ({ label, ...v })),
        productWiseSales: Array.from(productMap.values()).sort((a, b) => b.revenue - a.revenue),
        counterBreakdown: breakdown.counterBreakdown,
        paymentBreakdown: breakdown.paymentBreakdown,
        averageBillValue: breakdown.averageBillValue,
        billingHistory: bills,
        shoppingHistory,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // Vite / Static Frontend Serving + Real-Time WebSocket Server
  // ---------------------------------------------------------------------------
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  wss.on('error', () => {
    // Prevent unhandled WebSocketServer errors
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url ?? '', 'http://localhost');
    if (reqUrl.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    const token = reqUrl.searchParams.get('token')?.trim() ?? '';
    const payload = token ? verifyToken(token) : null;
    if (!payload) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    const userRow = db.prepare('SELECT id, role, is_active FROM users WHERE id = ?').get(payload.userId) as
      | { id: number; role: string; is_active: number }
      | undefined;
    if (!userRow || Number(userRow.is_active) !== 1 || !isRole(userRow.role)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const client: RealtimeClient = {
        ws,
        userId: Number(userRow.id),
        role: userRow.role as UserRole,
      };
      realtimeClients.add(client);
      ws.on('close', () => {
        realtimeClients.delete(client);
      });
      ws.on('error', () => {
        realtimeClients.delete(client);
      });
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART MALL HTTP + WebSocket server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
