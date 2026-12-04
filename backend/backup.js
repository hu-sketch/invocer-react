/**
 * backup.js – restoring a backup file, and automatic daily backups.
 *
 * A backup is simply a copy of the whole database (one .db file). It holds
 * everything: users, products, invoices, settings and the subscription, so a shop
 * that moves to a new computer brings its paid time along with its data.
 *
 * Restoring never loses anything: the uploaded file is opened and checked in memory
 * first, and the data being replaced is saved to the backups folder before the swap.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const { DB_PATH, SCHEMA_VERSION, prepareDatabase } = require('./db');
const { bad } = require('./lib');
const { License } = require('./license');

const BACKUP_DIR = path.join(path.dirname(DB_PATH), 'backups');
const SQLITE_MAGIC = Buffer.from('SQLite format 3\u0000');
const KEEP_AUTO = 14;          // daily automatic backups to keep
const KEEP_BEFORE_RESTORE = 5; // safety copies made before a restore

/** Route middleware: a backup is uploaded as the raw file (not JSON). */
const backupUpload = express.raw({ type: () => true, limit: '300mb' });

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d) => `${ymd(d).replace(/-/g, '')}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

const userCount = (db) => db.prepare('SELECT COUNT(*) AS c FROM users').get().c;

/** Write a copy of the live database into the backups folder (atomically). */
function writeBackupFile(db, name) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, name);
  fs.writeFileSync(file + '.tmp', db.exportBytes());
  fs.renameSync(file + '.tmp', file);
  return file;
}

function listBackups(prefix) {
  let names = [];
  try { names = fs.readdirSync(BACKUP_DIR); } catch { /* folder not created yet */ }
  return names.filter(n => n.startsWith(prefix) && n.endsWith('.db')).sort().reverse(); // newest first
}

function prune(prefix, keep) {
  for (const name of listBackups(prefix).slice(keep)) {
    try { fs.unlinkSync(path.join(BACKUP_DIR, name)); } catch { /* ignore */ }
  }
}

/**
 * Open an uploaded file in memory and make sure it really is an Invoicer Pro
 * database we can use. Returns a detached database, upgraded to the current schema.
 */
function openBackup(db, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 100 || !bytes.subarray(0, SQLITE_MAGIC.length).equals(SQLITE_MAGIC)) {
    throw bad('That file is not an Invoicer Pro backup. Choose the .db file you downloaded from Settings → Data & backup.');
  }
  let incoming;
  try {
    incoming = db.openDetached(bytes);
    const check = incoming.prepare('PRAGMA integrity_check').get();
    if (Object.values(check || {})[0] !== 'ok') throw new Error('integrity');
    if (!incoming.tableExists('users') || !(incoming.tableExists('products') || incoming.tableExists('inventory'))) {
      throw bad('That file is a database, but not an Invoicer Pro backup.');
    }
    if (incoming.userVersion > SCHEMA_VERSION) {
      throw bad('This backup was made by a newer version of Invoicer Pro. Install the latest version on this computer, then restore again.');
    }
    prepareDatabase(incoming);
    if (!incoming.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1").get().c) {
      throw bad('This backup has no active administrator account, so nobody could sign in after restoring it.');
    }
    return incoming;
  } catch (e) {
    incoming?.close();
    if (e.status) throw e; // one of our own messages
    throw bad('This backup file is damaged and cannot be read. Try another backup file.');
  }
}

/**
 * Replace the live data with a backup.
 * @returns {{company_name: string, admins: string[], counts: object, saved_previous: string|null}}
 */
function restoreBackup(db, license, bytes) {
  const incoming = openBackup(db, bytes);
  let safety = null;
  try {
    const theirs = License.readFrom(incoming);
    const merged = license.mergeForRestore(theirs);
    license.carryHistoryInto(incoming, theirs, merged);
    // Sessions belong to the computer the backup came from: everyone signs in again.
    incoming.prepare('DELETE FROM sessions').run();

    // Keep what is about to be replaced (skip a brand-new, still empty install).
    if (userCount(db) > 0) {
      safety = writeBackupFile(db, `before-restore-${stamp(new Date())}.db`);
      prune('before-restore-', KEEP_BEFORE_RESTORE);
    }

    db.adopt(incoming);
    license.adoptState(merged);
  } catch (e) {
    incoming.close();
    throw e;
  }

  const one = (sql) => db.prepare(sql).get().c;
  return {
    company_name: db.prepare("SELECT value FROM settings WHERE key = 'company_name'").get()?.value || '',
    admins: db.prepare("SELECT username FROM users WHERE role = 'admin' AND active = 1 ORDER BY id").all().map(u => u.username),
    counts: {
      users: one('SELECT COUNT(*) AS c FROM users'),
      products: one('SELECT COUNT(*) AS c FROM products'),
      customers: one('SELECT COUNT(*) AS c FROM customers'),
      invoices: one('SELECT COUNT(*) AS c FROM invoices'),
    },
    saved_previous: safety ? path.basename(safety) : null,
  };
}

/** Once a day, keep a copy of the database in the backups folder (last KEEP_AUTO days). */
function startAutoBackup(db) {
  const run = () => {
    try {
      if (!userCount(db)) return; // nothing worth saving before first-run setup
      const name = `auto-${ymd(new Date())}.db`;
      if (fs.existsSync(path.join(BACKUP_DIR, name))) return;
      writeBackupFile(db, name);
      prune('auto-', KEEP_AUTO);
    } catch (e) {
      console.error('[Backup] Automatic backup failed:', e.message);
    }
  };
  setTimeout(run, 15_000).unref();
  setInterval(run, 3600_000).unref();
  return run;
}

/** For the Settings page: where automatic backups are and when the last one was made. */
function backupInfo() {
  const auto = listBackups('auto-');
  let last = null;
  if (auto.length) {
    try { last = fs.statSync(path.join(BACKUP_DIR, auto[0])).mtime.toISOString(); } catch { /* ignore */ }
  }
  return { folder: BACKUP_DIR, auto_count: auto.length, auto_keep: KEEP_AUTO, last_auto_at: last };
}

module.exports = { restoreBackup, startAutoBackup, backupInfo, backupUpload, BACKUP_DIR };
