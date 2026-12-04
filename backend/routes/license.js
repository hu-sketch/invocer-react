/**
 * Subscription module: plan status, voucher activation, voucher history.
 * These routes stay reachable while the app is locked (see the gate in server.js).
 */
const express = require('express');
const { h, HttpError, str } = require('../lib');

// Guessing a voucher is hopeless (it is signed), but keep the door from being hammered.
const MAX_TRIES = 12;
const WINDOW_MS = 10 * 60 * 1000;
const tries = new Map();

function tooManyTries(ip) {
  const t = tries.get(ip);
  if (!t || Date.now() - t.first > WINDOW_MS) { tries.set(ip, { count: 1, first: Date.now() }); return false; }
  return ++t.count > MAX_TRIES;
}

module.exports = function licenseRoutes(db, { requireAuth, requireRole, audit, license }) {
  const r = express.Router();

  // Public: the sign-in screen shows "trial: 5 days left" and the lock screen needs the App ID.
  r.get('/license/status', (req, res) => res.json(license.status()));

  // Any signed-in user may enter a voucher (whoever is at the counter when it runs out).
  r.post('/license/redeem', requireAuth, h((req, res) => {
    if (tooManyTries(req.ip)) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.');
    const code = str(req.body?.code, 1000);
    if (!code) throw new HttpError(400, 'Enter your voucher code.');

    const { voucher, expires_at } = license.redeem(code, req.user.username);
    tries.delete(req.ip);
    audit(req, 'redeem_voucher', 'license', voucher.serial, { plan: voucher.plan_label, adds: voucher.adds, valid_until: expires_at });
    res.json({ message: `${voucher.plan_label} voucher applied.`, voucher, license: license.status() });
  }));

  r.get('/license/history', requireAuth, requireRole('admin'), (req, res) => res.json(license.history()));

  return r;
};
