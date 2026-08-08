/**
 * db.js – SQLite via sql.js (pure WebAssembly, no native compilation)
 *
 * sql.js is API-compatible with SQLite but stores the database in memory.
 * We persist it to disk (invocer.db) on every write operation.
 *
 * Drop-in replacement for better-sqlite3: same .prepare().run/get/all API.
 */

const fs      = require('fs');
const path    = require('path');
const initSql = require('sql.js');

const DB_PATH = path.join(__dirname, 'invocer.db');

// ── Synchronous-style wrapper around sql.js ──────────────────────────────────
class Database {
  constructor(sqlJs, fileBuffer) {
    this._db   = fileBuffer ? new sqlJs.Database(fileBuffer) : new sqlJs.Database();
    this._save = this._save.bind(this);
  }

  /** Persist the in-memory DB to disk after every write. */
  _save() {
    const data = this._db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
  }

  /** Execute raw SQL with no return value (schema, PRAGMA, etc.). */
  exec(sql) {
    this._db.run(sql);
    this._save();
    return this;
  }

  /** PRAGMA helper – sql.js ignores most PRAGMAs silently, which is fine. */
  pragma(statement) {
    try { this._db.run(`PRAGMA ${statement}`); } catch (_) {}
  }

  /**
   * Returns a statement object with .run(), .get(), and .all() methods,
   * matching the better-sqlite3 prepared-statement API.
   */
  prepare(sql) {
    const db   = this._db;
    const save = this._save;
    const isMutation = /^\s*(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER)/i.test(sql);

    return {
      /** Execute a mutation; returns the db instance (like better-sqlite3). */
      run(...args) {
        const params = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
        db.run(sql, params);
        save();
        return { changes: 1 };
      },

      /** Return the first matching row as a plain object, or undefined. */
      get(...args) {
        const params = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
        const result = db.exec(sql, params);
        if (!result.length || !result[0].values.length) return undefined;
        const cols = result[0].columns;
        const row  = result[0].values[0];
        return Object.fromEntries(cols.map((c, i) => [c, row[i]]));
      },

      /** Return all matching rows as an array of plain objects. */
      all(...args) {
        const params = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
        const result = db.exec(sql, params);
        if (!result.length) return [];
        const cols = result[0].columns;
        return result[0].values.map(row =>
          Object.fromEntries(cols.map((c, i) => [c, row[i]]))
        );
      },
    };
  }

  /**
   * Wraps a function in a BEGIN / COMMIT / ROLLBACK block.
   * Returns a callable just like better-sqlite3's db.transaction().
   */
  transaction(fn) {
    const db   = this._db;
    const save = this._save;
    return function (...args) {
      db.run('BEGIN');
      try {
        const result = fn(...args);
        db.run('COMMIT');
        save();
        return result;
      } catch (err) {
        try { db.run('ROLLBACK'); } catch (_) {}
        throw err;
      }
    };
  }
}

// ── Schema ───────────────────────────────────────────────────────────────────
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    username   TEXT    NOT NULL UNIQUE,
    password   TEXT    NOT NULL,
    name       TEXT    DEFAULT '',
    phone      TEXT    DEFAULT '',
    created_at TEXT    DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS inventory (
    id         TEXT    PRIMARY KEY,
    name       TEXT    NOT NULL,
    price      REAL    NOT NULL,
    qty        INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    DEFAULT (datetime('now')),
    updated_at TEXT    DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id           TEXT PRIMARY KEY,
    ref          TEXT NOT NULL,
    customer     TEXT NOT NULL,
    total        REAL NOT NULL,
    date_iso     TEXT NOT NULL,
    date_display TEXT NOT NULL,
    created_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS invoice_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id TEXT    NOT NULL,
    item_name  TEXT    NOT NULL,
    price      REAL    NOT NULL,
    qty        INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_inv_items ON invoice_items(invoice_id);
  CREATE INDEX IF NOT EXISTS idx_inv_date  ON invoices(date_iso);
`;

// ── Initialise and export ─────────────────────────────────────────────────────
async function initDB() {
  const sqlJs = await initSql();

  // Load existing DB file if it exists, otherwise create fresh
  let db;
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new Database(sqlJs, fileBuffer);
    console.log('[DB] Loaded existing database:', DB_PATH);
  } else {
    db = new Database(sqlJs, null);
    console.log('[DB] Creating new database:', DB_PATH);
  }

  // Run schema (all CREATE IF NOT EXISTS – safe to run every startup)
  db._db.run(SCHEMA);
  db._save();

  // Seed default admin if no users exist
  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get();
  if (!count || count.c === 0) {
    db.prepare('INSERT INTO users (username, password, name) VALUES (?, ?, ?)')
      .run('admin', 'admin123', 'Administrator');
    console.log('[DB] Default admin created  →  username: admin  password: admin123');
  }

  return db;
}

module.exports = { initDB };
