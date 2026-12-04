/**
 * db.js – SQLite via sql.js (pure WebAssembly, no native compilation).
 *
 * sql.js keeps the database in memory; we persist it to disk (invocer.db).
 *
 * IMPORTANT: sql.js `export()` ends any open transaction and discards
 * uncommitted writes, so we never export while a transaction is open.
 * Writes mark the DB dirty and a single save is scheduled for the next tick
 * (after the synchronous request handler / transaction has finished).
 */

const fs      = require('fs');
const path    = require('path');
const initSql = require('sql.js');
const { hashPassword, isHashed } = require('./security');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'invocer.db');

class Database {
  /**
   * @param {{persist?: boolean}} [opts]  persist:false keeps the database in memory only.
   *   Used to open and check a backup file without touching the live data on disk.
   */
  constructor(sqlJs, fileBuffer, { persist = true } = {}) {
    this._sqlJs = sqlJs;
    this._db = fileBuffer ? new sqlJs.Database(fileBuffer) : new sqlJs.Database();
    this._persist = persist;
    this._inTx = 0;
    this._saveScheduled = false;
  }

  /** Open another database (e.g. an uploaded backup) in memory only. */
  openDetached(bytes) {
    return new Database(this._sqlJs, bytes, { persist: false });
  }

  /**
   * Replace everything in this database with the contents of `other` (a detached
   * database that has already been checked) and write it to disk. `other` is consumed.
   */
  adopt(other) {
    if (this._inTx) throw new Error('Cannot replace the database during a transaction.');
    const old = this._db;
    this._db = other._db;
    other._db = null;
    try { old.close(); } catch (_) { /* already closed */ }
    this._db.run('PRAGMA foreign_keys = ON');
    this.saveNow();
  }

  close() {
    try { this._db?.close(); } catch (_) { /* already closed */ }
    this._db = null;
  }

  /**
   * Serialize the DB. sql.js export() closes and reopens the connection,
   * which resets connection-level PRAGMAs, so re-apply them afterwards.
   */
  exportBytes() {
    if (this._inTx) throw new Error('Cannot export during a transaction.');
    const data = Buffer.from(this._db.export());
    this._db.run('PRAGMA foreign_keys = ON');
    return data;
  }

  /** Write the in-memory DB to disk atomically (tmp file + rename). */
  saveNow() {
    if (!this._persist || this._inTx) return;
    const data = this.exportBytes();
    const tmp = DB_PATH + '.tmp';
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, DB_PATH);
  }

  _markDirty() {
    if (!this._persist || this._inTx || this._saveScheduled) return;
    this._saveScheduled = true;
    setImmediate(() => {
      this._saveScheduled = false;
      try { this.saveNow(); } catch (e) { console.error('[DB] Save failed:', e.message); }
    });
  }

  /** Execute raw SQL (may contain several statements). */
  exec(sql) {
    this._db.exec(sql);
    this._markDirty();
  }

  prepare(sql) {
    const self = this;
    const norm = (args) => (args.length === 1 && Array.isArray(args[0]) ? args[0] : args)
      .map(v => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));

    return {
      run(...args) {
        self._db.run(sql, norm(args));
        const changes = self._db.getRowsModified();
        const idRow = self._db.exec('SELECT last_insert_rowid()');
        self._markDirty();
        return { changes, lastInsertRowid: idRow[0]?.values[0][0] };
      },
      get(...args) {
        const stmt = self._db.prepare(sql);
        try {
          stmt.bind(norm(args));
          return stmt.step() ? stmt.getAsObject() : undefined;
        } finally { stmt.free(); }
      },
      all(...args) {
        const stmt = self._db.prepare(sql);
        const rows = [];
        try {
          stmt.bind(norm(args));
          while (stmt.step()) rows.push(stmt.getAsObject());
        } finally { stmt.free(); }
        return rows;
      },
    };
  }

  /** Wrap fn in BEGIN/COMMIT/ROLLBACK. Returns a callable (better-sqlite3 style). */
  transaction(fn) {
    const self = this;
    return function (...args) {
      if (self._inTx) return fn(...args); // nested: join outer transaction
      self._db.run('BEGIN');
      self._inTx++;
      try {
        const result = fn(...args);
        self._db.run('COMMIT');
        return result;
      } catch (err) {
        try { self._db.run('ROLLBACK'); } catch (_) { /* already rolled back */ }
        throw err;
      } finally {
        self._inTx--;
        self._markDirty();
      }
    };
  }

  get userVersion() {
    return this._db.exec('PRAGMA user_version')[0].values[0][0];
  }
  set userVersion(v) {
    this._db.run(`PRAGMA user_version = ${Number(v)}`);
  }

  tableExists(name) {
    return !!this.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name);
  }
}

// ── Schema (version 3) ───────────────────────────────────────────────────────
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    name          TEXT NOT NULL DEFAULT '',
    email         TEXT NOT NULL DEFAULT '',
    phone         TEXT NOT NULL DEFAULT '',
    role          TEXT NOT NULL DEFAULT 'sales' CHECK (role IN ('admin','sales','inventory')),
    active        INTEGER NOT NULL DEFAULT 1,
    last_login_at TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS categories (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS products (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    sku           TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL,
    category_id   INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    unit          TEXT NOT NULL DEFAULT 'pcs',
    cost_price    REAL NOT NULL DEFAULT 0,
    price         REAL NOT NULL,
    tax_rate      REAL NOT NULL DEFAULT 0,
    stock         INTEGER NOT NULL DEFAULT 0,
    reorder_level INTEGER NOT NULL DEFAULT 5,
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);

  CREATE TABLE IF NOT EXISTS suppliers (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT NOT NULL,
    contact_person TEXT NOT NULL DEFAULT '',
    phone          TEXT NOT NULL DEFAULT '',
    email          TEXT NOT NULL DEFAULT '',
    gstin          TEXT NOT NULL DEFAULT '',
    address        TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS customers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    phone      TEXT NOT NULL DEFAULT '',
    email      TEXT NOT NULL DEFAULT '',
    gstin      TEXT NOT NULL DEFAULT '',
    address    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    number        TEXT NOT NULL UNIQUE,
    customer_id   INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('paid','partial','unpaid','void')),
    subtotal      REAL NOT NULL,
    discount      REAL NOT NULL DEFAULT 0,
    tax_total     REAL NOT NULL DEFAULT 0,
    total         REAL NOT NULL,
    amount_paid   REAL NOT NULL DEFAULT 0,
    notes         TEXT NOT NULL DEFAULT '',
    created_by    INTEGER REFERENCES users(id),
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    voided_at     TEXT,
    voided_by     INTEGER REFERENCES users(id),
    void_reason   TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_invoices_created ON invoices(created_at);
  CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);

  CREATE TABLE IF NOT EXISTS invoice_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    name       TEXT NOT NULL,
    sku        TEXT NOT NULL DEFAULT '',
    qty        INTEGER NOT NULL,
    price      REAL NOT NULL,
    tax_rate   REAL NOT NULL DEFAULT 0,
    tax_amount REAL NOT NULL DEFAULT 0,
    line_total REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_invoice_items_inv ON invoice_items(invoice_id);

  CREATE TABLE IF NOT EXISTS payments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id  INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    amount      REAL NOT NULL,
    method      TEXT NOT NULL CHECK (method IN ('cash','upi','card','bank','other')),
    reference   TEXT NOT NULL DEFAULT '',
    received_by INTEGER REFERENCES users(id),
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_payments_inv ON payments(invoice_id);

  CREATE TABLE IF NOT EXISTS purchase_orders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    number      TEXT NOT NULL UNIQUE,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    status      TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','received','cancelled')),
    total       REAL NOT NULL DEFAULT 0,
    notes       TEXT NOT NULL DEFAULT '',
    created_by  INTEGER REFERENCES users(id),
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    received_at TEXT,
    received_by INTEGER REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS purchase_order_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    po_id      INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty        INTEGER NOT NULL,
    cost_price REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_po_items_po ON purchase_order_items(po_id);

  CREATE TABLE IF NOT EXISTS stock_movements (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id    INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    change        INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    type          TEXT NOT NULL CHECK (type IN ('opening','sale','purchase','adjustment','void')),
    reference     TEXT NOT NULL DEFAULT '',
    note          TEXT NOT NULL DEFAULT '',
    user_id       INTEGER REFERENCES users(id),
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_moves_product ON stock_movements(product_id);
  CREATE INDEX IF NOT EXISTS idx_moves_created ON stock_movements(created_at);

  CREATE TABLE IF NOT EXISTS audit_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER,
    username   TEXT NOT NULL DEFAULT '',
    action     TEXT NOT NULL,
    entity     TEXT NOT NULL DEFAULT '',
    entity_id  TEXT NOT NULL DEFAULT '',
    details    TEXT NOT NULL DEFAULT '',
    ip         TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

  -- App-level state that is not a user setting (the sealed subscription record).
  -- Kept apart from "settings" so it is never sent to the browser with them.
  CREATE TABLE IF NOT EXISTS app_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Vouchers that have been entered (shown on the Subscription page).
  CREATE TABLE IF NOT EXISTS license_vouchers (
    serial         INTEGER PRIMARY KEY,
    kind           TEXT NOT NULL,
    plan           TEXT NOT NULL,
    amount         INTEGER NOT NULL,
    issued_on      TEXT NOT NULL,
    redeemed_at    TEXT NOT NULL DEFAULT (datetime('now')),
    redeemed_by    TEXT NOT NULL DEFAULT '',
    expires_before TEXT NOT NULL DEFAULT '',
    expires_after  TEXT NOT NULL
  );
`;

const DEFAULT_SETTINGS = {
  company_name:      'Invoicer Pro',
  company_tagline:   'Smart Billing Solution',
  company_address:   '',
  company_phone:     '',
  company_email:     '',
  company_gstin:     '',
  currency_symbol:   '₹',
  invoice_prefix:    'INV-',
  invoice_next_no:   '1',
  po_prefix:         'PO-',
  po_next_no:        '1',
  default_tax_rate:  '18',
  max_discount_pct:  '10',
  invoice_footer:    'Thank you for your business!',
  session_hours:     '12',
};

// v3 adds app_meta + license_vouchers (subscriptions). Older databases gain them automatically.
const SCHEMA_VERSION = 3;

/**
 * Migrate the v1 database (plaintext users, `inventory` table, text ids)
 * into the v2 schema, preserving any existing data.
 */
function migrateFromV1(db) {
  const legacyUsers = db.tableExists('users') && !db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='password_hash'").get();
  if (!legacyUsers && !db.tableExists('inventory')) return;

  console.log('[DB] Migrating legacy v1 database to v2…');
  const tx = db.transaction(() => {
    if (legacyUsers) db._db.run('ALTER TABLE users RENAME TO users_v1');
    if (db.tableExists('invoices'))      db._db.run('ALTER TABLE invoices RENAME TO invoices_v1');
    if (db.tableExists('invoice_items')) db._db.run('ALTER TABLE invoice_items RENAME TO invoice_items_v1');
    db._db.run('DROP INDEX IF EXISTS idx_inv_items');
    db._db.run('DROP INDEX IF EXISTS idx_inv_date');
    db._db.exec(SCHEMA);

    if (legacyUsers) {
      for (const u of db.prepare('SELECT * FROM users_v1').all()) {
        db.prepare('INSERT INTO users (username, password_hash, name, phone, role, created_at) VALUES (?,?,?,?,?,?)')
          .run(u.username, hashPassword(u.password), u.name || '', u.phone || '',
               u.username === 'admin' ? 'admin' : 'sales', u.created_at || null);
      }
      db._db.run('DROP TABLE users_v1');
    }

    const productMap = {};
    if (db.tableExists('inventory')) {
      let n = 1;
      for (const it of db.prepare('SELECT * FROM inventory').all()) {
        const r = db.prepare('INSERT INTO products (sku, name, price, stock) VALUES (?,?,?,?)')
          .run('SKU-' + String(n++).padStart(4, '0'), it.name, it.price, it.qty);
        productMap[it.name.toLowerCase()] = r.lastInsertRowid;
        db.prepare("INSERT INTO stock_movements (product_id, change, balance_after, type, note) VALUES (?,?,?,'opening','Migrated from v1')")
          .run(r.lastInsertRowid, it.qty, it.qty);
      }
      db._db.run('DROP TABLE inventory');
    }

    if (db.tableExists('invoices_v1')) {
      let maxNo = 0;
      for (const inv of db.prepare('SELECT * FROM invoices_v1 ORDER BY date_iso').all()) {
        const r = db.prepare(`INSERT INTO invoices (number, customer_name, status, subtotal, total, amount_paid, created_at)
                              VALUES (?,?,'paid',?,?,?,?)`)
          .run(inv.ref, inv.customer, inv.total, inv.total, inv.total, inv.date_iso.replace('T', ' ').slice(0, 19));
        const m = /(\d+)$/.exec(inv.ref || ''); if (m) maxNo = Math.max(maxNo, +m[1]);
        for (const it of db.prepare('SELECT * FROM invoice_items_v1 WHERE invoice_id = ?').all(inv.id)) {
          db.prepare('INSERT INTO invoice_items (invoice_id, product_id, name, qty, price, line_total) VALUES (?,?,?,?,?,?)')
            .run(r.lastInsertRowid, productMap[it.item_name.toLowerCase()] || null, it.item_name, it.qty, it.price, it.qty * it.price);
        }
      }
      db._db.run('DROP TABLE invoice_items_v1');
      db._db.run('DROP TABLE invoices_v1');
      if (maxNo) db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('invoice_next_no', ?)").run(String(maxNo + 1));
    }
  });
  tx();
}

/**
 * Bring any Invoicer Pro database up to the current schema: migrate old layouts,
 * create missing tables, fill in default settings, hash stray plaintext passwords.
 * Used for the live database at start-up and for a backup that is being restored.
 */
function prepareDatabase(db) {
  db._db.run('PRAGMA foreign_keys = ON');

  if (db.userVersion < SCHEMA_VERSION) migrateFromV1(db);
  db._db.exec(SCHEMA);
  db.userVersion = SCHEMA_VERSION;

  // Default settings (only fills missing keys)
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, v);
  }

  // Safety net: any stray plaintext passwords get hashed.
  for (const u of db.prepare('SELECT id, password_hash FROM users').all()) {
    if (!isHashed(u.password_hash)) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(u.password_hash), u.id);
    }
  }
}

async function initDB() {
  const sqlJs = await initSql();
  const exists = fs.existsSync(DB_PATH);
  const db = new Database(sqlJs, exists ? fs.readFileSync(DB_PATH) : null);
  console.log(`[DB] ${exists ? 'Loaded' : 'Creating'} database: ${DB_PATH}`);

  prepareDatabase(db);

  // Seed a default admin if there are no users — except in setup-wizard mode
  // (desktop app), where the owner creates the first admin on first launch.
  const { c } = db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (c === 0 && process.env.INVOICER_SETUP_WIZARD !== '1') {
    db.prepare("INSERT INTO users (username, password_hash, name, role) VALUES ('admin', ?, 'Administrator', 'admin')")
      .run(hashPassword('admin123'));
    console.log('[DB] Default admin created  →  username: admin  password: admin123');
  }

  db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  db.saveNow();
  return db;
}

module.exports = { initDB, prepareDatabase, DB_PATH, DEFAULT_SETTINGS, SCHEMA_VERSION };
