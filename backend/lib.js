/**
 * lib.js – shared helpers for route modules:
 * errors, validation, money rounding, auth middleware, audit log, settings.
 */
const { hashToken } = require('./security');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad       = (msg) => new HttpError(400, msg);
const notFound  = (what = 'Resource') => new HttpError(404, `${what} not found.`);
const forbidden = () => new HttpError(403, 'You do not have permission to do that.');

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// ── Input coercion / validation ─────────────────────────────────────────────
const str = (v, max = 500) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));

function reqStr(v, label, max = 200) {
  const s = str(v, max);
  if (!s) throw bad(`${label} is required.`);
  return s;
}

function num(v, label, { min = -Infinity, max = Infinity, integer = false, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${label} is required.`);
    return undefined;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
    throw bad(`Enter a valid ${label.toLowerCase()}.`);
  }
  return n;
}

function oneOf(v, label, allowed) {
  if (!allowed.includes(v)) throw bad(`Invalid ${label.toLowerCase()}.`);
  return v;
}

const optionalEmail = (v) => {
  const s = str(v, 120);
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Enter a valid email address.');
  return s;
};
const optionalPhone = (v) => {
  const s = str(v, 20).replace(/[\s-]/g, '');
  if (s && !/^\+?\d{7,15}$/.test(s)) throw bad('Enter a valid phone number.');
  return s;
};

/** Parse pagination params with sane bounds. */
function paging(q, defLimit = 50) {
  const limit  = Math.min(Math.max(parseInt(q.limit, 10) || defLimit, 1), 500);
  const offset = Math.max(parseInt(q.offset, 10) || 0, 0);
  return { limit, offset };
}

/** Date → 'YYYY-MM-DD HH:MM:SS' in UTC (the format SQLite datetime('now') uses). */
const toSqlUtc = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

/**
 * Local calendar dates (YYYY-MM-DD) → inclusive UTC bounds for comparing
 * against created_at columns. The server's local timezone defines "a day".
 */
function dateRange(q) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const from = re.test(q.from || '') ? toSqlUtc(new Date(`${q.from}T00:00:00`)) : null;
  const to   = re.test(q.to   || '') ? toSqlUtc(new Date(`${q.to}T23:59:59.999`)) : null;
  return { from, to };
}

// ── Wrap sync/async handlers so thrown errors reach the error middleware ─────
const h = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) { next(e); }
};

function makeHelpers(db) {
  // ── Settings ───────────────────────────────────────────────────────────────
  function getSettings() {
    const out = {};
    for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
    return out;
  }
  const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value;

  /** Allocate the next document number for a counter (invoice / po). Call inside a tx. */
  function nextNumber(prefixKey, counterKey) {
    const prefix = getSetting(prefixKey) || '';
    let n = parseInt(getSetting(counterKey), 10) || 1;
    const table = counterKey.startsWith('po') ? 'purchase_orders' : 'invoices';
    // Skip any number that already exists (e.g. prefix changed back).
    while (db.prepare(`SELECT 1 FROM ${table} WHERE number = ?`).get(prefix + String(n).padStart(4, '0'))) n++;
    db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(String(n + 1), counterKey);
    return prefix + String(n).padStart(4, '0');
  }

  // ── Audit ──────────────────────────────────────────────────────────────────
  function audit(req, action, entity = '', entityId = '', details = '') {
    db.prepare('INSERT INTO audit_log (user_id, username, action, entity, entity_id, details, ip) VALUES (?,?,?,?,?,?,?)')
      .run(req.user?.id ?? null, req.user?.username ?? '', action, entity, String(entityId ?? ''),
           typeof details === 'string' ? details : JSON.stringify(details), req.ip || '');
  }

  // ── Stock ledger ───────────────────────────────────────────────────────────
  /** Change a product's stock and record the movement. Call inside a tx. */
  function moveStock({ productId, change, type, reference = '', note = '', userId = null, allowNegative = false }) {
    const p = db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(productId);
    if (!p) throw notFound('Product');
    const balance = p.stock + change;
    if (balance < 0 && !allowNegative) {
      throw bad(`Insufficient stock for "${p.name}" (available ${p.stock}, requested ${-change}).`);
    }
    db.prepare("UPDATE products SET stock = ?, updated_at = datetime('now') WHERE id = ?").run(balance, productId);
    db.prepare('INSERT INTO stock_movements (product_id, change, balance_after, type, reference, note, user_id) VALUES (?,?,?,?,?,?,?)')
      .run(productId, change, balance, type, reference, note, userId);
    return balance;
  }

  // ── Auth middleware ────────────────────────────────────────────────────────
  function requireAuth(req, res, next) {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next(new HttpError(401, 'Please sign in.'));
    const row = db.prepare(`
      SELECT u.id, u.username, u.name, u.email, u.phone, u.role, u.active, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > datetime('now')`).get(hashToken(token));
    if (!row || !row.active) return next(new HttpError(401, 'Your session has expired. Please sign in again.'));
    req.user = row;
    req.tokenHash = hashToken(token);
    next();
  }

  const requireRole = (...roles) => (req, res, next) =>
    (req.user && roles.includes(req.user.role)) ? next() : next(forbidden());

  return { getSettings, getSetting, nextNumber, audit, moveStock, requireAuth, requireRole };
}

module.exports = {
  HttpError, bad, notFound, forbidden, round2,
  str, reqStr, num, oneOf, optionalEmail, optionalPhone, paging, dateRange, toSqlUtc,
  h, makeHelpers,
};
