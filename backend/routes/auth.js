const express = require('express');
const { verifyPassword, hashPassword, newToken, hashToken, passwordProblem } = require('../security');
const { h, bad, HttpError, reqStr, optionalEmail, optionalPhone } = require('../lib');
const { restoreBackup, backupUpload } = require('../backup');

// Simple in-memory brute-force protection: 5 failures / 15 min per IP+username.
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map();

function throttleKey(req, username) { return `${req.ip}|${String(username).toLowerCase()}`; }
function isLocked(key) {
  const f = failures.get(key);
  if (!f) return false;
  if (Date.now() - f.first > WINDOW_MS) { failures.delete(key); return false; }
  return f.count >= MAX_FAILS;
}
function recordFailure(key) {
  const f = failures.get(key);
  if (!f || Date.now() - f.first > WINDOW_MS) failures.set(key, { count: 1, first: Date.now() });
  else f.count++;
}

const publicUser = (u) => ({
  id: u.id, username: u.username, name: u.name, email: u.email, phone: u.phone, role: u.role,
});

module.exports = function authRoutes(db, { requireAuth, audit, getSetting, license }) {
  const r = express.Router();

  r.post('/login', h((req, res) => {
    const username = reqStr(req.body.username, 'Username', 64);
    const password = String(req.body.password || '');
    if (!password) throw bad('Password is required.');

    const key = throttleKey(req, username);
    if (isLocked(key)) throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes.');

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user || !verifyPassword(password, user.password_hash)) {
      recordFailure(key);
      throw new HttpError(401, 'Invalid username or password.');
    }
    if (!user.active) throw new HttpError(403, 'This account has been deactivated. Contact your administrator.');
    failures.delete(key);

    const token = newToken();
    const hours = Math.min(Math.max(parseInt(getSetting('session_hours'), 10) || 12, 1), 720);
    db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`)
      .run(hashToken(token), user.id, `+${hours} hours`);
    db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
    req.user = user;
    audit(req, 'login', 'user', user.id);
    res.json({ token, user: publicUser(user) });
  }));

  // ── First-run setup (only possible while there are no users at all) ──────
  const needsSetup = () => db.prepare('SELECT COUNT(*) AS c FROM users').get().c === 0;

  r.get('/setup-status', (req, res) => res.json({ needs_setup: needsSetup() }));

  r.post('/setup', h((req, res) => {
    if (!needsSetup()) throw new HttpError(403, 'Setup has already been completed.');
    const companyName = reqStr(req.body.company_name, 'Business name', 100);
    const name = reqStr(req.body.name, 'Your name', 100);
    const username = reqStr(req.body.username, 'Username', 32);
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) throw bad('Username must be 3–32 characters: letters, numbers, . _ -');
    const password = String(req.body.password || '');
    const problem = passwordProblem(password);
    if (problem) throw bad(problem);

    const token = newToken();
    const hours = Math.min(Math.max(parseInt(getSetting('session_hours'), 10) || 12, 1), 720);
    const user = db.transaction(() => {
      if (!needsSetup()) throw new HttpError(403, 'Setup has already been completed.');
      const { lastInsertRowid: id } = db.prepare(
        "INSERT INTO users (username, password_hash, name, role, last_login_at) VALUES (?,?,?,'admin',datetime('now'))"
      ).run(username, hashPassword(password), name);
      db.prepare("UPDATE settings SET value = ? WHERE key = 'company_name'").run(companyName);
      db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`)
        .run(hashToken(token), id, `+${hours} hours`);
      const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      req.user = u;
      audit(req, 'initial_setup', 'user', id, { username, company: companyName });
      return u;
    })();
    license.ensure(); // the free trial starts now
    res.status(201).json({ token, user: publicUser(user) });
  }));

  // Moving from another computer: instead of creating a new workspace, load a backup.
  // Like /setup, this only works while the app has no users at all.
  r.post('/setup/restore', (req, res, next) => (needsSetup()
    ? next()
    : next(new HttpError(403, 'This app is already set up. Sign in as an administrator and restore from Settings → Data & backup.'))
  ), backupUpload, h((req, res) => {
    const result = restoreBackup(db, license, req.body);
    audit(req, 'restore_backup', 'database', '', { during: 'first-run setup' });
    res.json({ message: 'Backup restored. Sign in with your existing username and password.', ...result });
  }));

  r.post('/logout', requireAuth, h((req, res) => {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.tokenHash);
    res.json({ ok: true });
  }));

  r.get('/me', requireAuth, (req, res) => res.json(publicUser(req.user)));

  r.put('/profile', requireAuth, h((req, res) => {
    const name  = reqStr(req.body.name, 'Name', 100);
    const email = optionalEmail(req.body.email);
    const phone = optionalPhone(req.body.phone);
    db.prepare("UPDATE users SET name = ?, email = ?, phone = ?, updated_at = datetime('now') WHERE id = ?")
      .run(name, email, phone, req.user.id);
    audit(req, 'update_profile', 'user', req.user.id);
    res.json(publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)));
  }));

  r.put('/password', requireAuth, h((req, res) => {
    const current = String(req.body.currentPassword || '');
    const next    = String(req.body.newPassword || '');
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(current, user.password_hash)) throw new HttpError(400, 'Current password is incorrect.');
    const problem = passwordProblem(next);
    if (problem) throw bad(problem);
    if (current === next) throw bad('New password must be different from the current one.');

    db.transaction(() => {
      db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
        .run(hashPassword(next), user.id);
      // Sign out every other session for this user.
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(user.id, req.tokenHash);
      audit(req, 'change_password', 'user', user.id);
    })();
    res.json({ message: 'Password updated. Other sessions have been signed out.' });
  }));

  return r;
};

module.exports.publicUser = publicUser;
