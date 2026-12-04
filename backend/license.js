/**
 * license.js – offline subscription: a 7-day free trial, then prepaid vouchers.
 *
 * How it works
 *   • When a shop creates its workspace it gets TRIAL_DAYS of free use.
 *   • After that the app locks (see the gate in server.js) until a voucher is entered.
 *     Nothing is ever deleted: a lock only blocks the screens, the data stays as it is.
 *   • A voucher is a code signed by the seller. It adds time (1 month, 12 months, …) on
 *     top of whatever is left, is tied to one shop + computer (the "App ID"), and works once.
 *
 * The licence lives INSIDE the database (table app_meta), so it travels with a backup
 * when a shop moves to a new computer. It is sealed with an HMAC, and time is measured
 * against a clock that never runs backwards, so editing the file or the Windows date
 * does not buy extra days. This stops casual cheating; it is not unbreakable.
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const codec = require('./voucher-codec');
const { HttpError, toSqlUtc } = require('./lib');
const { DB_PATH } = require('./db');

const TRIAL_DAYS = 7;
const DAY = codec.DAY_MS;
/** Save the clock high-water mark at most this often (each save rewrites the DB file). */
const MARK_EVERY_MS = 10 * 60 * 1000;
/** Warn about the PC clock only when it is clearly wrong, not for a time-zone hiccup. */
const CLOCK_WARN_MS = 24 * 3600 * 1000;

// ── Sealing (tamper-evidence for the stored licence) ─────────────────────────
const SEAL_KEY = crypto.createHash('sha256').update('invoicer-pro/license-seal/v1').digest();
const hmac = (text) => crypto.createHmac('sha256', SEAL_KEY).update(text).digest('hex');
/** Object → text that carries its own checksum. */
function seal(obj) {
  const s = JSON.stringify(obj);
  return JSON.stringify({ s, h: hmac(s) });
}
/** Text → object. Throws if the text was edited. The checksum covers the stored text exactly. */
function unseal(text) {
  const { s, h } = JSON.parse(text);
  const want = hmac(String(s));
  if (typeof h !== 'string' || h.length !== want.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(want))) {
    throw new Error('Seal does not match.');
  }
  return JSON.parse(s);
}

function checkState(st) {
  if (!st || st.v !== 1 || !codec.isInstallId(st.install) || !Number.isFinite(Date.parse(st.expires))
      || !Number.isFinite(st.mark) || !Array.isArray(st.serials)) {
    throw new Error('Unreadable licence.');
  }
  return st;
}

// ── Dates (the shop's local calendar) ────────────────────────────────────────
const iso = (ms) => new Date(ms).toISOString();
const startOfLocalDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** Plans always run to the end of a day, so a shop is never locked in the middle of billing. */
const endOfLocalDay = (ms) => { const d = new Date(ms); d.setHours(23, 59, 59, 999); return d.getTime(); };
/** Same day next month(s); 31 Jan + 1 month = 28/29 Feb. */
function addMonths(ms, months) {
  const d = new Date(ms);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}
const calendarDaysBetween = (fromMs, toMs) => Math.round((startOfLocalDay(toMs) - startOfLocalDay(fromMs)) / DAY);

// ── This computer ────────────────────────────────────────────────────────────
let fingerprintCache;
/** A stable id for this machine (never sent anywhere; only a 15-bit hash of it is used). */
function machineFingerprint() {
  if (fingerprintCache) return fingerprintCache;
  let id = '';
  try {
    if (process.platform === 'win32') {
      const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
      const out = execFileSync(reg, ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { encoding: 'utf8', timeout: 4000, windowsHide: true });
      id = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{8,})/.exec(out)?.[1] || '';
    } else if (process.platform === 'darwin') {
      const out = execFileSync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 4000 });
      id = /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(out)?.[1] || '';
    } else {
      for (const file of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
        try { id = fs.readFileSync(file, 'utf8').trim(); } catch { /* try the next one */ }
        if (id) break;
      }
    }
  } catch { /* fall back below */ }
  if (!id) id = [os.hostname(), os.platform(), os.arch(), os.cpus()[0]?.model || ''].join('|');
  fingerprintCache = id.toLowerCase();
  return fingerprintCache;
}
const deviceTagOf = (fingerprint) =>
  crypto.createHash('sha256').update('invoicer-pro/device\n' + fingerprint).digest().readUInt16BE(0) & 0x7fff;

/**
 * Two small files outside the database remember when this computer first started a
 * trial and which vouchers it has used, so wiping the database does not restart the trial.
 */
function defaultSidecarPaths() {
  const second = process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'InvoicerPro', 'device.dat')
    : path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'invoicer-pro', 'device.dat');
  return [path.join(path.dirname(DB_PATH), 'device.dat'), second];
}

/** The seller's contact details and price list (backend/vendor.config.js), cleaned for display. */
function loadVendorInfo() {
  let cfg = {};
  try { cfg = require('./vendor.config.js') || {}; } catch { /* optional file */ }
  const text = (v, max = 80) => String(v ?? '').trim().slice(0, max);
  const s = cfg.seller || {};
  return {
    name: text(s.name), phone: text(s.phone, 30), whatsapp: text(s.whatsapp, 20).replace(/\D/g, ''),
    email: text(s.email), upi: text(s.upi, 60), note: text(s.note, 200),
    plans: (Array.isArray(cfg.plans) ? cfg.plans : [])
      .map(p => ({ name: text(p?.name, 40), price: text(p?.price, 40) }))
      .filter(p => p.name && p.price),
  };
}

const invalidVoucher = () => new HttpError(400,
  'This voucher code is not valid. Please check it for typing mistakes, or ask your seller to send it again.');

class License {
  /**
   * @param {object} db  the Database wrapper from db.js
   * @param {object} [opts]  for tests only: publicKey, now, mono, deviceTag, sidecarPaths, vendor
   */
  constructor(db, opts = {}) {
    this.db = db;
    this.publicKey = crypto.createPublicKey(opts.publicKey || require('./license-public-key'));
    this.now = opts.now || Date.now;
    this.mono = opts.mono || (() => Number(process.hrtime.bigint() / 1000000n));
    this.deviceTag = opts.deviceTag ?? deviceTagOf(machineFingerprint());
    this.sidecarPaths = opts.sidecarPaths || defaultSidecarPaths();
    this.vendor = opts.vendor || loadVendorInfo();
    this.state = null;
    this._anchor(this.now());
    this.reload();
  }

  // ── The clock ──────────────────────────────────────────────────────────────
  _anchor(markMs) { this._markWall = markMs; this._markMono = this.mono(); }

  /**
   * "Now" for licence purposes: the PC clock, but never earlier than the latest time
   * this app has already seen plus the time it has been running since. Setting the
   * Windows date back therefore gains nothing.
   */
  effectiveNow() {
    return Math.max(this.now(), this._markWall + (this.mono() - this._markMono));
  }

  /** Remember how far time has got. Cheap; writes to disk at most every MARK_EVERY_MS. */
  touch(force = false) {
    if (!this.state) return;
    const n = this.effectiveNow();
    if (n <= this.state.mark || (!force && n - this.state.mark < MARK_EVERY_MS)) return;
    this.state.mark = n;
    this._anchor(n);
    this._save();
  }

  // ── Storage ────────────────────────────────────────────────────────────────
  _save(state = this.state) {
    this.db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('license', ?)").run(seal(state));
  }

  /** Read the licence from the database (at start-up and after a restore). */
  reload() {
    this.state = null;
    const row = this.db.prepare("SELECT value FROM app_meta WHERE key = 'license'").get();
    if (!row) { this.ensure(); return; }
    try {
      this.state = checkState(unseal(row.value));
    } catch {
      // Somebody edited the stored licence (or it is damaged). Keep the shop's identity
      // if it is still readable so its App ID stays the same, but the remaining time is void.
      let install;
      try { install = JSON.parse(JSON.parse(row.value).s).install; } catch { /* unreadable */ }
      const n = this.now();
      this.state = {
        v: 1, install: codec.isInstallId(install) ? install : codec.newInstallId(),
        started: iso(n), expires: iso(n - 1000), plan: 'none', paid: false, tampered: true, mark: n, serials: [],
      };
      this._save();
    }
    this._anchor(this.state.mark);
    this.touch(true);
  }

  _readSidecar() {
    const out = { trial_started: null, serials: [] };
    for (const file of this.sidecarPaths) {
      try {
        const d = unseal(fs.readFileSync(file, 'utf8'));
        if (Number.isFinite(d.trial_started) && (out.trial_started === null || d.trial_started < out.trial_started)) {
          out.trial_started = d.trial_started;
        }
        for (const s of Array.isArray(d.serials) ? d.serials : []) if (!out.serials.includes(s)) out.serials.push(s);
      } catch { /* missing or edited: ignore this copy */ }
    }
    return out;
  }

  _writeSidecar(data) {
    const text = seal({ v: 1, trial_started: data.trial_started, serials: data.serials });
    for (const file of this.sidecarPaths) {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
      } catch { /* best effort */ }
    }
  }

  /**
   * Start the free trial if this workspace has users but no licence yet (first-run
   * setup, or an upgrade from a version without subscriptions). The trial is counted
   * from the first time THIS COMPUTER started one, so a fresh database does not get
   * another 7 days.
   */
  ensure() {
    if (this.state) return this.state;
    if (!this.db.prepare('SELECT COUNT(*) AS c FROM users').get().c) return null;
    const n = this.effectiveNow();
    const side = this._readSidecar();
    const started = side.trial_started !== null && side.trial_started < n ? side.trial_started : n;
    this._writeSidecar({ ...side, trial_started: started });
    this.state = {
      v: 1, install: codec.newInstallId(), started: iso(started),
      expires: iso(endOfLocalDay(started + TRIAL_DAYS * DAY)), plan: 'trial', paid: false, mark: n, serials: [],
    };
    this._anchor(n);
    this._save();
    return this.state;
  }

  // ── Status ─────────────────────────────────────────────────────────────────
  /** What the customer sends to the seller: this shop + this computer. */
  appId() { return this.state ? codec.makeAppId(this.state.install, this.deviceTag) : null; }

  isLocked() {
    if (!this.state) return false;
    const expires = Date.parse(this.state.expires);
    const locked = this.effectiveNow() >= expires;
    // Remember (once) that time ran out, so setting the PC clock back cannot undo it.
    if (locked && this.state.mark < expires) this.touch(true);
    return locked;
  }

  status() {
    const common = { trial_days: TRIAL_DAYS, vendor: this.vendor };
    // No users yet: the first-run screen is showing. The trial starts when setup finishes.
    if (!this.state) return { ...common, state: 'setup', locked: false, app_id: null };
    const active = !this.isLocked();
    const st = this.state;
    const now = this.effectiveNow();
    const expires = Date.parse(st.expires);
    return {
      ...common,
      state: active ? (st.paid ? 'active' : 'trial') : 'expired',
      locked: !active,
      paid: !!st.paid,
      tampered: !!st.tampered,
      plan: st.plan,
      plan_label: st.plan === 'none' ? '' : codec.planLabel(st.plan),
      started_at: st.started,
      expires_at: st.expires,
      days_left: active ? Math.max(calendarDaysBetween(now, expires), 0) : 0,
      app_id: this.appId(),
      clock_warning: this.now() < now - CLOCK_WARN_MS,
    };
  }

  history() {
    return this.db.prepare('SELECT * FROM license_vouchers ORDER BY redeemed_at DESC, rowid DESC').all()
      .map(r => ({ ...r, plan_label: codec.planLabel(r.plan), adds: codec.describeAmount(r.kind, r.amount) }));
  }

  // ── Vouchers ───────────────────────────────────────────────────────────────
  /** Apply a voucher code. Throws HttpError(400) with a message the shop can act on. */
  redeem(code, username = '') {
    if (!this.state) throw new HttpError(400, 'Finish setting up Invoicer Pro first.');
    let v;
    try {
      v = codec.readVoucher(code, this.publicKey);
    } catch (e) {
      if (!(e instanceof codec.VoucherError)) throw e;
      if (e.reason === 'length') {
        throw new HttpError(400, `A voucher code has ${codec.CODE_LEN} letters and digits. Please check that you copied the whole code.`);
      }
      throw invalidVoucher();
    }

    const st = this.state;
    const now = this.effectiveNow();
    const appId = this.appId();

    if (v.installId === null) {
      // An "any shop" voucher must be short-lived, so a leaked code dies quickly.
      if (!(v.window >= 1 && v.window <= codec.MAX_OPEN_WINDOW)) throw invalidVoucher();
    } else if (v.installId !== st.install) {
      throw new HttpError(400, `This voucher was made for a different shop. Send your App ID (${appId}) to your seller and ask for a new voucher.`);
    }
    if (v.deviceTag !== null && v.deviceTag !== this.deviceTag) {
      throw new HttpError(400, `This voucher was made for a different computer. Send the App ID shown here (${appId}) to your seller and ask for a new voucher.`);
    }
    const side = this._readSidecar();
    if (st.serials.includes(v.serial) || side.serials.includes(v.serial)) {
      throw new HttpError(400, 'This voucher has already been used. Each voucher works only once.');
    }
    // A "valid until" voucher is the seller's repair tool for a shop whose clock went
    // wrong, so it is judged by the PC clock; everything else by the no-going-back clock.
    const clockOff = this.now() < now - CLOCK_WARN_MS;
    const when = v.kind === 'until' ? this.now() : now;
    const issued = codec.dayStart(v.issuedDay);
    if (when < issued - 2 * DAY) {
      throw new HttpError(400, "This computer's date looks wrong (it is behind). Set the correct date and time, then try again.");
    }
    if (v.window && when >= issued + (v.window + 1) * DAY) {
      throw new HttpError(400, clockOff
        ? 'The date on this computer was changed, so this voucher cannot be accepted. Tell your seller: they can send a special voucher that fixes it.'
        : `This voucher was not used in time: it had to be entered within ${v.window} days of ${v.issuedOn}. Ask your seller for a new one.`);
    }

    const before = Date.parse(st.expires);
    let after;
    if (v.kind === 'until') {
      const d = new Date(codec.dayStart(v.amount));
      after = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999).getTime();
    } else {
      // Time is added on top of what is left, so renewing early never wastes days.
      const base = Math.max(now, before);
      after = endOfLocalDay(v.kind === 'months' ? addMonths(base, v.amount) : base + v.amount * DAY);
    }

    const next = {
      ...st, expires: iso(after), plan: v.plan, paid: st.paid || v.plan !== 'trial',
      serials: [...st.serials, v.serial],
      // A "valid until" voucher is the seller's repair tool: it also trusts the PC clock again.
      mark: v.kind === 'until' ? this.now() : now,
    };
    delete next.tampered;

    this.db.transaction(() => {
      this._save(next);
      this.db.prepare(`INSERT OR REPLACE INTO license_vouchers
        (serial, kind, plan, amount, issued_on, redeemed_at, redeemed_by, expires_before, expires_after)
        VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(v.serial, v.kind, v.plan, v.amount, v.issuedOn, toSqlUtc(new Date(this.now())), String(username || ''), st.expires, next.expires);
    })();
    this.state = next;
    this._anchor(next.mark);
    this._writeSidecar({ ...side, serials: [...side.serials, v.serial] });

    return {
      voucher: { serial: v.serial, plan: v.plan, plan_label: codec.planLabel(v.plan), adds: codec.describeAmount(v.kind, v.amount) },
      expires_at: next.expires,
    };
  }

  // ── Backup restore ─────────────────────────────────────────────────────────
  /** The licence stored inside another database (a backup being restored), or null. */
  static readFrom(db) {
    try {
      const row = db.prepare("SELECT value FROM app_meta WHERE key = 'license'").get();
      return row ? checkState(unseal(row.value)) : null;
    } catch { return null; }
  }

  /**
   * Which licence the app should have after a backup is restored. Paid time is never
   * lost: the licence that runs longer wins (this computer's or the backup's), and
   * every voucher either of them has used stays used.
   */
  mergeForRestore(incoming) {
    const cur = this.state;
    if (!incoming || !cur) return incoming || cur ? { ...(incoming || cur) } : null;
    const winner = Date.parse(cur.expires) > Date.parse(incoming.expires) ? cur : incoming;
    return {
      ...winner,
      serials: [...new Set([...incoming.serials, ...cur.serials])],
      mark: Math.max(cur.mark, incoming.mark),
    };
  }

  /**
   * Before the database is swapped for a backup: when this computer's licence is the one
   * that survives, copy its "vouchers used" list into the backup too, so the list on the
   * Subscription page still matches the plan. (If the backup's licence wins, so does its list.)
   */
  carryHistoryInto(incomingDb, incoming, merged) {
    const cur = this.state;
    if (!cur || !merged || merged.install !== cur.install) return;
    // A list that belongs to another shop (or to no readable licence) does not describe this plan.
    if (!incoming || incoming.install !== cur.install) incomingDb.prepare('DELETE FROM license_vouchers').run();
    const insert = incomingDb.prepare(`INSERT OR REPLACE INTO license_vouchers
      (serial, kind, plan, amount, issued_on, redeemed_at, redeemed_by, expires_before, expires_after)
      VALUES (?,?,?,?,?,?,?,?,?)`);
    for (const r of this.db.prepare('SELECT * FROM license_vouchers').all()) {
      insert.run(r.serial, r.kind, r.plan, r.amount, r.issued_on, r.redeemed_at, r.redeemed_by, r.expires_before, r.expires_after);
    }
  }

  /** After the database has been swapped for a backup: store the merged licence in it. */
  adoptState(next) {
    this.state = next ? checkState(next) : null;
    if (!this.state) { this.ensure(); return; }
    this._anchor(this.state.mark);
    this._save();
    this.touch(true);
  }
}

module.exports = { License, TRIAL_DAYS, loadVendorInfo };
