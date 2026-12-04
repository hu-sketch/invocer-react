/**
 * Admin module: users & roles, company settings, audit log, database backup and restore.
 */
const express = require('express');
const { hashPassword, passwordProblem } = require('../security');
const { h, bad, notFound, str, reqStr, oneOf, optionalEmail, optionalPhone, paging, num } = require('../lib');
const { DEFAULT_SETTINGS } = require('../db');
const { restoreBackup, backupInfo, backupUpload } = require('../backup');

const ROLES = ['admin', 'sales', 'inventory'];
const USER_COLS = 'id, username, name, email, phone, role, active, last_login_at, created_at';

module.exports = function adminRoutes(db, { requireAuth, requireRole, audit, getSettings, getSetting, license }) {
  const r = express.Router();
  const adminOnly = [requireAuth, requireRole('admin')];

  const activeAdmins = () => db.prepare("SELECT COUNT(*) AS c FROM users WHERE role='admin' AND active=1").get().c;

  // ── Users ─────────────────────────────────────────────────────────────────
  r.get('/users', adminOnly, (req, res) => {
    res.json(db.prepare(`SELECT ${USER_COLS} FROM users ORDER BY active DESC, name COLLATE NOCASE`).all());
  });

  r.post('/users', adminOnly, h((req, res) => {
    const username = reqStr(req.body.username, 'Username', 32);
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) throw bad('Username must be 3–32 characters: letters, numbers, . _ -');
    const password = String(req.body.password || '');
    const problem = passwordProblem(password);
    if (problem) throw bad(problem);
    const role  = oneOf(req.body.role, 'Role', ROLES);
    const name  = reqStr(req.body.name, 'Full name', 100);
    const email = optionalEmail(req.body.email);
    const phone = optionalPhone(req.body.phone);

    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
      throw bad('That username is already taken.');
    }
    const { lastInsertRowid: id } = db.prepare(
      'INSERT INTO users (username, password_hash, name, email, phone, role) VALUES (?,?,?,?,?,?)'
    ).run(username, hashPassword(password), name, email, phone, role);
    audit(req, 'create_user', 'user', id, { username, role });
    res.status(201).json(db.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).get(id));
  }));

  r.put('/users/:id', adminOnly, h((req, res) => {
    const id = Number(req.params.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) throw notFound('User');

    const role   = req.body.role   !== undefined ? oneOf(req.body.role, 'Role', ROLES) : u.role;
    const active = req.body.active !== undefined ? (req.body.active ? 1 : 0) : u.active;
    const name   = req.body.name   !== undefined ? reqStr(req.body.name, 'Full name', 100) : u.name;
    const email  = req.body.email  !== undefined ? optionalEmail(req.body.email) : u.email;
    const phone  = req.body.phone  !== undefined ? optionalPhone(req.body.phone) : u.phone;

    if (id === req.user.id && (role !== 'admin' || !active)) {
      throw bad('You cannot remove your own admin access or deactivate yourself.');
    }
    if (u.role === 'admin' && u.active && (role !== 'admin' || !active) && activeAdmins() <= 1) {
      throw bad('At least one active administrator is required.');
    }

    db.transaction(() => {
      db.prepare("UPDATE users SET name=?, email=?, phone=?, role=?, active=?, updated_at=datetime('now') WHERE id=?")
        .run(name, email, phone, role, active, id);
      if (!active || role !== u.role) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      const changes = {};
      if (role !== u.role) changes.role = `${u.role} → ${role}`;
      if (active !== u.active) changes.active = active ? 'activated' : 'deactivated';
      audit(req, 'update_user', 'user', id, { username: u.username, ...changes });
    })();
    res.json(db.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).get(id));
  }));

  r.post('/users/:id/reset-password', adminOnly, h((req, res) => {
    const id = Number(req.params.id);
    const u = db.prepare('SELECT id, username FROM users WHERE id = ?').get(id);
    if (!u) throw notFound('User');
    const password = String(req.body.password || '');
    const problem = passwordProblem(password);
    if (problem) throw bad(problem);
    db.transaction(() => {
      db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(hashPassword(password), id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      audit(req, 'reset_password', 'user', id, { username: u.username });
    })();
    res.json({ message: `Password reset for ${u.username}. They have been signed out everywhere.` });
  }));

  // ── Settings ──────────────────────────────────────────────────────────────
  // Readable by every signed-in user (needed for invoices / currency display).
  r.get('/settings', requireAuth, (req, res) => res.json(getSettings()));

  const SETTING_RULES = {
    company_name:     (v) => reqStr(v, 'Company name', 100),
    company_tagline:  (v) => str(v, 120),
    company_address:  (v) => str(v, 300),
    company_phone:    (v) => optionalPhone(v),
    company_email:    (v) => optionalEmail(v),
    company_gstin:    (v) => {
      const s = str(v, 15).toUpperCase();
      if (s && !/^[0-9A-Z]{15}$/.test(s)) throw bad('GSTIN must be 15 letters/digits.');
      return s;
    },
    currency_symbol:  (v) => reqStr(v, 'Currency symbol', 4),
    invoice_prefix:   (v) => str(v, 10),
    po_prefix:        (v) => str(v, 10),
    invoice_next_no:  (v) => String(num(v, 'Next invoice number', { min: 1, integer: true })),
    default_tax_rate: (v) => String(num(v, 'Default tax rate', { min: 0, max: 100 })),
    max_discount_pct: (v) => String(num(v, 'Max discount for sales staff', { min: 0, max: 100 })),
    invoice_footer:   (v) => str(v, 200),
    session_hours:    (v) => String(num(v, 'Session length', { min: 1, max: 720, integer: true })),
  };

  r.put('/settings', adminOnly, h((req, res) => {
    const updates = {};
    for (const [k, v] of Object.entries(req.body || {})) {
      if (!SETTING_RULES[k]) continue;
      updates[k] = SETTING_RULES[k](v);
    }
    const changed = Object.keys(updates).filter(k => updates[k] !== getSetting(k));
    db.transaction(() => {
      for (const k of changed) db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, updates[k]);
      if (changed.length) audit(req, 'update_settings', 'settings', '', { keys: changed });
    })();
    res.json(getSettings());
  }));

  r.get('/settings/defaults', adminOnly, (req, res) => res.json(DEFAULT_SETTINGS));

  // ── Audit log ─────────────────────────────────────────────────────────────
  r.get('/audit', adminOnly, (req, res) => {
    const { limit, offset } = paging(req.query, 50);
    const where = [];
    const args = [];
    if (req.query.q) {
      where.push('(username LIKE ? OR action LIKE ? OR entity LIKE ? OR details LIKE ?)');
      const like = `%${req.query.q}%`;
      args.push(like, like, like, like);
    }
    if (req.query.user_id) { where.push('user_id = ?'); args.push(Number(req.query.user_id)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) AS c FROM audit_log ${w}`).get(...args).c;
    const rows = db.prepare(`SELECT * FROM audit_log ${w} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    res.json({ total, rows });
  });

  // ── Backup ────────────────────────────────────────────────────────────────
  r.get('/backup', adminOnly, h((req, res) => {
    audit(req, 'download_backup', 'database');
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="invoicer-backup-${stamp}.db"`);
    res.send(db.exportBytes());
  }));

  r.get('/backup/info', adminOnly, (req, res) => res.json(backupInfo()));

  // ── Restore ───────────────────────────────────────────────────────────────
  // Replaces ALL data with an uploaded backup (moving to a new computer, or going back
  // to an earlier copy). The data being replaced is saved to the backups folder first.
  r.post('/restore', adminOnly, backupUpload, h((req, res) => {
    const result = restoreBackup(db, license, req.body);
    // Recorded in the restored database (its audit log replaced the old one). The user id
    // belongs to the replaced data, so only the name is kept.
    audit({ ip: req.ip, user: { username: req.user.username } }, 'restore_backup', 'database', '',
      { saved_previous: result.saved_previous });
    res.json({
      message: 'Backup restored. Sign in again with a username and password from the backup.',
      ...result,
    });
  }));

  return r;
};
