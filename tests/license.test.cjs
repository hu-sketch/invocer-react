/**
 * Subscription + backup tests.   npm test
 *
 * Runs against a throw-away database in the temp folder with a fake clock and a
 * throw-away signing key, so nothing here touches real data, real keys or this PC's
 * trial record. One test (the seller tool) uses the real key if it is present.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'invoicer-test-'));
process.env.DB_PATH = path.join(SCRATCH, 'invocer.db');
process.env.INVOICER_SETUP_WIZARD = '1'; // like the desktop app: no default admin

const codec = require('../backend/voucher-codec');
const { initDB, prepareDatabase } = require('../backend/db');
const { License } = require('../backend/license');
const { start } = require('../backend/server');

const DAY = 86400000;
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const PUBLIC_PEM = publicKey.export({ type: 'spki', format: 'pem' });
const DEVICE = 4321;
const START = new Date(2026, 10, 12, 10, 0, 0).getTime(); // 12 Nov 2026, 10:00 local
const endOfDay = (y, m, d) => new Date(y, m, d, 23, 59, 59, 999).toISOString();

let serials = 1000;
let sidecars = 0;
let live; // the on-disk scratch database (also our factory for in-memory ones)

/** Sign a voucher the way the seller tool does. */
function voucher(clock, opts = {}) {
  const payload = codec.encodePayload({
    kind: 'months', amount: 1, plan: 'monthly', window: 30, deviceTag: DEVICE,
    serial: ++serials, issuedDay: codec.dayOf(opts.issuedAt ?? clock.t), ...opts,
  });
  return codec.packVoucher(payload, crypto.sign(null, codec.signedBytes(payload), privateKey));
}

const newSidecars = () => { const n = ++sidecars; return [path.join(SCRATCH, `device-${n}a.dat`), path.join(SCRATCH, `device-${n}b.dat`)]; };

function memoryDb({ withUser = true } = {}) {
  const db = live.openDetached();
  prepareDatabase(db);
  if (withUser) db.prepare("INSERT INTO users (username, password_hash, name, role) VALUES ('owner', 'scrypt$00$00', 'Owner', 'admin')").run();
  return db;
}

/** A shop: in-memory database + licence + its own clock and device files. */
function world({ withUser = true, sidecarPaths = newSidecars(), clock = { t: START, mono: 0 } } = {}) {
  const db = memoryDb({ withUser });
  const opts = { publicKey: PUBLIC_PEM, now: () => clock.t, mono: () => clock.mono, deviceTag: DEVICE, sidecarPaths, vendor: { plans: [] } };
  const w = { db, clock, opts, license: new License(db, opts) };
  w.pass = (days) => { clock.t += days * DAY; clock.mono += days * DAY; };
  w.installId = () => w.license.state.install;
  w.reopen = () => (w.license = new License(db, opts));
  return w;
}

const rejects = (fn, pattern) => assert.throws(fn, (e) => e.status === 400 && pattern.test(e.message), `expected a 400 matching ${pattern}`);

test.before(async () => { live = await initDB(); });
test.after(() => { try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch { /* ignore */ } });

// ── Formats ──────────────────────────────────────────────────────────────────
test('base32 round-trips any bytes', () => {
  for (let len = 0; len <= 90; len++) {
    const buf = crypto.randomBytes(len);
    assert.deepEqual(codec.b32decode(codec.b32encode(buf), len), buf);
  }
});

test('App ID: round-trip, forgiving input, typo detection', () => {
  const install = codec.newInstallId();
  const appId = codec.makeAppId(install, 12345);
  assert.match(appId, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  assert.deepEqual(codec.parseAppId(appId), { appId, installId: install, deviceTag: 12345 });
  assert.equal(codec.parseAppId(` ${appId.toLowerCase().replace(/-/g, ' ')} `).installId, install);

  // Every single-character mistake must be caught (or be the same character after tidying).
  // Typing mistakes: the check character is 5 bits, so about 31 in 32 single-character
  // slips are caught, and one that gets through never points at the same shop + computer.
  const raw = appId.replace(/-/g, '');
  let tried = 0, caught = 0;
  for (let i = 0; i < raw.length; i++) {
    for (const ch of codec.ALPHABET) {
      if (ch === raw[i]) continue;
      tried++;
      let parsed = null;
      try { parsed = codec.parseAppId(raw.slice(0, i) + ch + raw.slice(i + 1)); } catch { caught++; }
      if (parsed) assert.notDeepEqual([parsed.installId, parsed.deviceTag], [install, 12345]);
    }
  }
  assert.ok(caught / tried > 0.9, `only ${caught} of ${tried} typos were caught`);
  assert.throws(() => codec.parseAppId('ABCD-EFGH'), /12 letters and digits/);
});

test('voucher: genuine codes read back, altered or foreign codes do not', () => {
  const clock = { t: START };
  const install = codec.newInstallId();
  const code = voucher(clock, { installId: install, plan: 'yearly', amount: 12 });
  assert.equal(codec.normalize(code).length, codec.CODE_LEN);

  const v = codec.readVoucher(code.toLowerCase().replace(/-/g, '\n '), publicKey);
  assert.deepEqual([v.kind, v.amount, v.plan, v.installId, v.deviceTag, v.window], ['months', 12, 'yearly', install, DEVICE, 30]);

  const raw = codec.normalize(code);
  const flipped = raw.slice(0, 10) + (raw[10] === '7' ? '8' : '7') + raw.slice(11);
  assert.throws(() => codec.readVoucher(flipped, publicKey), (e) => e.reason === 'signature');
  assert.throws(() => codec.readVoucher(raw.slice(0, 100), publicKey), (e) => e.reason === 'length');

  const other = crypto.generateKeyPairSync('ed25519').publicKey;
  assert.throws(() => codec.readVoucher(code, other), (e) => e.reason === 'signature');
});

// ── Trial ────────────────────────────────────────────────────────────────────
test('trial: starts with the first user, lasts 7 days, then locks', () => {
  const w = world({ withUser: false });
  assert.deepEqual([w.license.status().state, w.license.status().locked], ['setup', false]);

  w.db.prepare("INSERT INTO users (username, password_hash, name, role) VALUES ('owner', 'scrypt$00$00', 'Owner', 'admin')").run();
  w.license.ensure();
  let s = w.license.status();
  assert.deepEqual([s.state, s.locked, s.days_left, s.paid, s.plan_label], ['trial', false, 7, false, 'Free trial']);
  assert.equal(s.expires_at, endOfDay(2026, 10, 19));
  assert.match(s.app_id, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);

  w.pass(7); // the last day: still usable, ends tonight
  s = w.license.status();
  assert.deepEqual([s.state, s.locked, s.days_left], ['trial', false, 0]);

  w.pass(1);
  s = w.license.status();
  assert.deepEqual([s.state, s.locked, s.days_left, s.paid], ['expired', true, 0, false]);
  assert.equal(w.license.isLocked(), true);
});

test('trial belongs to the computer: a fresh database does not get another 7 days', () => {
  const sidecarPaths = newSidecars();
  const clock = { t: START, mono: 0 };
  const first = world({ sidecarPaths, clock });
  first.pass(3);

  const second = world({ sidecarPaths, clock }); // e.g. the data file was deleted
  assert.notEqual(second.installId(), first.installId());
  assert.equal(second.license.status().expires_at, first.license.status().expires_at);
  assert.equal(second.license.status().days_left, 4);

  first.pass(5);
  const third = world({ sidecarPaths, clock });
  assert.deepEqual([third.license.status().state, third.license.status().locked], ['expired', true]);

  // One of the two device files is enough.
  fs.rmSync(sidecarPaths[0]);
  assert.equal(world({ sidecarPaths, clock }).license.status().locked, true);
});

// ── Vouchers ─────────────────────────────────────────────────────────────────
test('voucher: unlocks an expired app, works once, shows in history', () => {
  const w = world();
  w.pass(8);
  assert.equal(w.license.isLocked(), true);

  const code = voucher(w.clock, { installId: w.installId() });
  const r = w.license.redeem(code, 'owner');
  assert.equal(r.voucher.plan_label, 'Monthly');
  const s = w.license.status();
  assert.deepEqual([s.state, s.locked, s.paid, s.plan_label], ['active', false, true, 'Monthly']);
  assert.equal(s.expires_at, endOfDay(2026, 11, 20)); // activated 20 Nov → through 20 Dec
  assert.equal(s.days_left, 30);

  rejects(() => w.license.redeem(code, 'owner'), /already been used/);
  const history = w.license.history();
  assert.equal(history.length, 1);
  assert.deepEqual([history[0].plan_label, history[0].adds, history[0].redeemed_by], ['Monthly', '1 month', 'owner']);
});

test('voucher: renewing early adds on top of the time that is left', () => {
  const w = world();
  w.license.redeem(voucher(w.clock, { installId: w.installId() }), 'owner');      // day 0 of the trial
  assert.equal(w.license.status().expires_at, endOfDay(2026, 11, 19));             // trial end (19 Nov) + 1 month
  w.license.redeem(voucher(w.clock, { installId: w.installId(), plan: 'yearly', amount: 12 }), 'owner');
  assert.equal(w.license.status().expires_at, endOfDay(2027, 11, 19));
  assert.equal(w.license.status().plan_label, 'Yearly');
});

test('voucher: month ends are handled (31 Jan + 1 month = 28 Feb)', () => {
  const w = world();
  w.license.redeem(voucher(w.clock, { installId: w.installId(), kind: 'until', amount: codec.ymdToDay('2027-01-31'), plan: 'custom' }), 'owner');
  assert.equal(w.license.status().expires_at, endOfDay(2027, 0, 31));
  w.license.redeem(voucher(w.clock, { installId: w.installId() }), 'owner');
  assert.equal(w.license.status().expires_at, endOfDay(2027, 1, 28));
});

test('voucher: tied to one shop and one computer', () => {
  const w = world();
  rejects(() => w.license.redeem(voucher(w.clock, { installId: codec.newInstallId() }), 'owner'), /different shop/);
  rejects(() => w.license.redeem(voucher(w.clock, { installId: w.installId(), deviceTag: DEVICE + 1 }), 'owner'), /different computer/);
  assert.equal(w.license.status().state, 'trial');

  // "--any-computer": same shop, whatever PC it now runs on.
  w.license.redeem(voucher(w.clock, { installId: w.installId(), deviceTag: null }), 'owner');
  assert.equal(w.license.status().state, 'active');
});

test('voucher: must be used in time, and garbage is refused politely', () => {
  const w = world();
  const old = voucher(w.clock, { installId: w.installId(), issuedAt: START - 40 * DAY });
  rejects(() => w.license.redeem(old, 'owner'), /not used in time/);
  const future = voucher(w.clock, { installId: w.installId(), issuedAt: START + 10 * DAY });
  rejects(() => w.license.redeem(future, 'owner'), /date looks wrong/);

  rejects(() => w.license.redeem('HELLO', 'owner'), /135 letters and digits/);
  rejects(() => w.license.redeem('7'.repeat(135), 'owner'), /not valid/);
  rejects(() => w.license.redeem('', 'owner'), /135 letters and digits/);
  assert.equal(w.license.status().state, 'trial');
});

test('voucher: an "any shop" promo code works once per computer and must be short-lived', () => {
  const sidecarPaths = newSidecars();
  const clock = { t: START, mono: 0 };
  const a = world({ sidecarPaths, clock });
  const promo = voucher(clock, { installId: null, deviceTag: null, kind: 'days', amount: 14, plan: 'trial' });
  a.license.redeem(promo, 'owner');
  assert.deepEqual([a.license.status().state, a.license.status().paid], ['trial', false]); // still a trial, just longer
  assert.equal(a.license.status().expires_at, endOfDay(2026, 11, 3));

  const b = world({ sidecarPaths, clock }); // same PC, fresh database
  rejects(() => b.license.redeem(promo, 'owner'), /already been used/);

  const c = world();                         // another shop, another PC
  c.license.redeem(promo, 'owner');
  rejects(() => c.license.redeem(voucher(clock, { installId: null, deviceTag: null, window: 0 }), 'owner'), /not valid/);
  rejects(() => c.license.redeem(voucher(clock, { installId: null, deviceTag: null, window: 200 }), 'owner'), /not valid/);
});

// ── Cheating ─────────────────────────────────────────────────────────────────
test('editing the stored licence voids it, keeps the App ID, and a voucher repairs it', () => {
  const w = world();
  const appId = w.license.status().app_id;
  const row = w.db.prepare("SELECT value FROM app_meta WHERE key = 'license'").get();
  const outer = JSON.parse(row.value);
  outer.s = JSON.stringify({ ...JSON.parse(outer.s), expires: '2099-01-01T00:00:00.000Z' });
  w.db.prepare("UPDATE app_meta SET value = ? WHERE key = 'license'").run(JSON.stringify(outer));

  w.reopen();
  let s = w.license.status();
  assert.deepEqual([s.state, s.locked, s.tampered, s.app_id], ['expired', true, true, appId]);
  w.reopen(); // and it stays that way
  assert.equal(w.license.status().tampered, true);

  w.license.redeem(voucher(w.clock, { installId: w.installId() }), 'owner');
  s = w.license.status();
  assert.deepEqual([s.state, s.tampered, s.app_id], ['active', false, appId]);
});

test('settings API never exposes the licence record', () => {
  const w = world();
  const keys = w.db.prepare('SELECT key FROM settings').all().map(r => r.key);
  assert.ok(keys.length > 5 && !keys.some(k => /licen[cs]e/i.test(k)));
});

test('setting the PC clock back does not bring an expired app back', () => {
  const w = world();
  w.pass(8);
  assert.equal(w.license.status().locked, true);

  w.clock.t -= 30 * DAY; // Windows date set back a month
  assert.equal(w.license.status().locked, true);
  assert.equal(w.license.status().clock_warning, true);
  w.reopen();            // …and the app restarted
  assert.equal(w.license.status().locked, true);
});

test('time the app spends running counts even while the PC clock is wrong', () => {
  const w = world();
  w.license.touch(true);
  w.clock.t -= 5 * DAY;   // clock set back during the trial
  assert.equal(w.license.status().days_left, 7);
  w.pass(8);              // 8 days of use; the wall clock says only day 3
  assert.equal(w.license.status().locked, true);
});

test('a "valid until" voucher from the seller repairs a shop whose clock was wrong', () => {
  const w = world();
  w.clock.t += 400 * DAY;          // PC clock jumped far ahead: the trial looks over…
  assert.equal(w.license.status().locked, true);
  w.clock.t -= 400 * DAY;          // …and stays over after the date is corrected
  assert.equal(w.license.status().locked, true);

  w.license.redeem(voucher(w.clock, { installId: w.installId(), kind: 'until', amount: codec.ymdToDay('2026-12-31'), plan: 'trial' }), 'owner');
  const s = w.license.status();
  assert.deepEqual([s.state, s.locked, s.clock_warning, s.expires_at], ['trial', false, false, endOfDay(2026, 11, 31)]);
});

// ── Restore: which licence wins ──────────────────────────────────────────────
test('restore never loses paid time', () => {
  const w = world();
  const trialState = { ...w.license.state, serials: [...w.license.state.serials] }; // what an old backup holds
  w.license.redeem(voucher(w.clock, { installId: w.installId(), plan: 'yearly', amount: 12 }), 'owner');
  const paid = w.license.state;

  // Same shop, older backup: keep the later date and every used voucher.
  let next = w.license.mergeForRestore(trialState);
  assert.deepEqual([next.install, next.expires, next.paid, next.serials], [paid.install, paid.expires, true, paid.serials]);

  // Backup from another shop with LESS time: this computer's licence stays.
  const other = world();
  next = w.license.mergeForRestore(other.license.state);
  assert.deepEqual([next.install, next.expires], [paid.install, paid.expires]);

  // Backup with MORE time than this (trial) computer: the backup's licence moves in.
  next = other.license.mergeForRestore(paid);
  assert.deepEqual([next.install, next.expires, next.paid], [paid.install, paid.expires, true]);

  // Backup from before subscriptions existed: nothing changes here.
  assert.deepEqual(w.license.mergeForRestore(null), paid);

  // "Vouchers used" follows the licence that survives.
  const listed = (db) => db.prepare('SELECT serial FROM license_vouchers ORDER BY serial').all().map(r => r.serial);
  const mine = listed(w.db);
  assert.equal(mine.length, 1);
  other.license.redeem(voucher(other.clock, { installId: other.installId() }), 'owner'); // the other shop has a voucher too
  const theirs = listed(other.db);

  let backup = memoryDb();                       // older backup of this shop: gets this shop's list
  w.license.carryHistoryInto(backup, trialState, w.license.mergeForRestore(trialState));
  assert.deepEqual(listed(backup), mine);

  backup = memoryDb();                           // another shop's backup with less time: its list is replaced by ours
  backup.prepare("INSERT INTO license_vouchers (serial, kind, plan, amount, issued_on, expires_after) VALUES (?, 'months', 'monthly', 1, '2026-11-12', '2026-12-12')").run(theirs[0]);
  w.license.carryHistoryInto(backup, other.license.state, w.license.mergeForRestore(other.license.state));
  assert.deepEqual(listed(backup), mine);

  backup = memoryDb();                           // our backup into the other (shorter) shop: the backup's list is kept as it is
  backup.prepare("INSERT INTO license_vouchers (serial, kind, plan, amount, issued_on, expires_after) VALUES (?, 'months', 'yearly', 12, '2026-11-12', '2027-11-19')").run(mine[0]);
  other.license.carryHistoryInto(backup, paid, other.license.mergeForRestore(paid));
  assert.deepEqual(listed(backup), mine);
});

// ── The real API ─────────────────────────────────────────────────────────────
test('API: trial → lock → voucher → backup → restore → new computer', async (t) => {
  const clock = { t: START, mono: 0 };
  const licenseOptions = {
    publicKey: PUBLIC_PEM, now: () => clock.t, mono: () => clock.mono, deviceTag: DEVICE,
    sidecarPaths: newSidecars(), vendor: { name: 'Test Seller', whatsapp: '919999999999', plans: [] },
  };
  const quiet = console.log;
  console.log = () => {};
  t.after(() => { console.log = quiet; });

  let app = await start({ port: 0, licenseOptions });
  t.after(() => app.server.close());
  let base = `http://127.0.0.1:${app.port}/api`;
  let token = null;

  async function call(method, route, { body, file, auth = true } = {}) {
    const headers = {};
    if (auth && token) headers.Authorization = `Bearer ${token}`;
    if (file) headers['Content-Type'] = 'application/octet-stream';
    else if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + route, { method, headers, body: file ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  }
  const login = async () => {
    const r = await call('POST', '/auth/login', { body: { username: 'owner', password: 'secret123' }, auth: false });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    token = r.data.token;
  };
  const product = (sku) => call('POST', '/products', { body: { sku, name: `Item ${sku}`, price: 100, cost_price: 60, tax_rate: 18, opening_stock: 5 } });
  const skus = async () => (await call('GET', '/products')).data.map(p => p.sku).sort();

  // First run: no licence yet, then the owner creates the workspace and the trial starts.
  let r = await call('GET', '/license/status');
  assert.deepEqual([r.status, r.data.state, r.data.locked], [200, 'setup', false]);
  r = await call('POST', '/auth/setup', { body: { company_name: 'Sharma Electronics', name: 'Owner', username: 'owner', password: 'secret123' } });
  assert.equal(r.status, 201);
  token = r.data.token;
  r = await call('GET', '/license/status', { auth: false });
  assert.deepEqual([r.data.state, r.data.days_left, r.data.vendor.name], ['trial', 7, 'Test Seller']);
  const appId = r.data.app_id;
  const { installId } = codec.parseAppId(appId);

  assert.equal((await product('A-1')).status, 201);
  const trialBackup = (await call('GET', '/backup')).data; // an early backup, taken during the trial
  assert.equal(trialBackup.subarray(0, 15).toString(), 'SQLite format 3');

  // Trial over: screens are blocked, but sign-in, settings, backup and activation still work.
  clock.t += 8 * DAY; clock.mono += 8 * DAY;
  r = await call('GET', '/products');
  assert.deepEqual([r.status, r.data.code], [402, 'LICENSE_REQUIRED']);
  assert.equal((await product('X-1')).status, 402);
  assert.equal((await call('GET', '/settings')).status, 200);
  assert.equal((await call('GET', '/auth/me')).status, 200);
  assert.equal((await call('GET', '/backup')).status, 200);
  assert.equal((await call('GET', '/license/status')).data.locked, true);

  // Activation.
  assert.equal((await call('POST', '/license/redeem', { body: { code: 'nonsense' } })).status, 400);
  assert.equal((await call('POST', '/license/redeem', { body: { code: voucher(clock, { installId }) }, auth: false })).status, 401);
  r = await call('POST', '/license/redeem', { body: { code: voucher(clock, { installId }) } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual([r.data.license.state, r.data.license.locked, r.data.license.plan_label], ['active', false, 'Monthly']);
  const paidUntil = r.data.license.expires_at;

  // Nothing was deleted by the lock; work continues.
  assert.deepEqual(await skus(), ['A-1']);
  assert.equal((await product('B-2')).status, 201);
  assert.equal((await call('GET', '/license/history')).data.length, 1);
  const audit = (await call('GET', '/audit', {})).data.rows.map(a => a.action);
  assert.ok(audit.includes('redeem_voucher'));

  // Bad uploads are refused and change nothing.
  assert.equal((await call('POST', '/restore', { file: Buffer.from('not a database at all, just some text '.repeat(10)) })).status, 400);
  const foreign = live.openDetached();
  foreign.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)');
  r = await call('POST', '/restore', { file: foreign.exportBytes() });
  assert.deepEqual([r.status, /not an Invoicer Pro backup/.test(r.data.error)], [400, true]);
  assert.equal((await call('POST', '/restore', { file: trialBackup, auth: false })).status, 401);
  assert.deepEqual(await skus(), ['A-1', 'B-2']);

  // Restore the early backup: data goes back, the paid plan stays, the old data is kept as a file.
  r = await call('POST', '/restore', { file: trialBackup });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual([r.data.company_name, r.data.admins, r.data.counts.products], ['Sharma Electronics', ['owner'], 1]);
  assert.match(r.data.saved_previous, /^before-restore-\d{8}-\d{6}\.db$/);
  assert.ok(fs.existsSync(path.join(SCRATCH, 'backups', r.data.saved_previous)));
  assert.equal((await call('GET', '/products')).status, 401); // everyone signs in again
  await login();
  assert.deepEqual(await skus(), ['A-1']);
  r = await call('GET', '/license/status');
  assert.deepEqual([r.data.state, r.data.expires_at, r.data.app_id], ['active', paidUntil, appId]);
  // The list of vouchers used still shows the one that paid for this plan.
  assert.deepEqual((await call('GET', '/license/history')).data.map(v => v.plan_label), ['Monthly']);
  const fullBackup = (await call('GET', '/backup')).data;

  // A database from before subscriptions (v1 layout) restores too, and is migrated.
  const legacyFile = path.join(ROOT, 'backend', 'invocer.v2-backup.db');
  if (fs.existsSync(legacyFile)) {
    r = await call('POST', '/restore', { file: fs.readFileSync(legacyFile) });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.ok(r.data.admins.length >= 1);
    r = await call('GET', '/license/status', { auth: false });
    assert.deepEqual([r.data.state, r.data.expires_at], ['active', paidUntil]); // this PC's paid plan survives
    assert.equal(app.db.prepare('SELECT COUNT(*) AS c FROM license_vouchers').get().c, 1); // and so does its voucher list
  }

  // New computer: a fresh install has no users. Its first-run screen takes the backup.
  app.server.close();
  app.db.saveNow(); // flush, so the old instance has nothing left to write
  fs.rmSync(process.env.DB_PATH);
  const pc2 = { ...licenseOptions, deviceTag: DEVICE + 7, sidecarPaths: newSidecars() };
  app = await start({ port: 0, licenseOptions: pc2 });
  t.after(() => app.server.close());
  base = `http://127.0.0.1:${app.port}/api`;
  token = null;

  assert.equal((await call('GET', '/license/status')).data.state, 'setup');
  assert.equal((await call('POST', '/auth/setup/restore', { file: Buffer.from('junk') })).status, 400);
  r = await call('POST', '/auth/setup/restore', { file: fullBackup });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.admins, ['owner']);
  assert.equal((await call('POST', '/auth/setup/restore', { file: fullBackup })).status, 403); // only on an empty app
  assert.equal((await call('POST', '/auth/setup', { body: { company_name: 'X', name: 'Y', username: 'intruder', password: 'secret123' } })).status, 403);

  await login(); // same username and password as on the old computer
  assert.deepEqual(await skus(), ['A-1']);
  r = await call('GET', '/license/status');
  assert.deepEqual([r.data.state, r.data.expires_at, r.data.locked], ['active', paidUntil, false]); // the plan moved with the data
  assert.notEqual(r.data.app_id, appId);                                   // new computer → new App ID…
  assert.equal(codec.parseAppId(r.data.app_id).installId, installId);     // …but the same shop

  // A voucher made for the old computer is refused here; one for the new App ID renews it.
  r = await call('POST', '/license/redeem', { body: { code: voucher(clock, { installId, plan: 'yearly', amount: 12 }) } });
  assert.deepEqual([r.status, /different computer/.test(r.data.error)], [400, true]);
  r = await call('POST', '/license/redeem', { body: { code: voucher(clock, { installId, plan: 'yearly', amount: 12, deviceTag: DEVICE + 7 }) } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.license.plan_label, 'Yearly');
  assert.deepEqual((await call('GET', '/license/history')).data.map(v => v.plan_label), ['Yearly', 'Monthly']); // history moved too
});

// ── The seller tool, with the real key ───────────────────────────────────────
test('seller tool: a voucher from `npm run voucher` is accepted by the shipped public key', (t) => {
  if (!fs.existsSync(path.join(ROOT, 'vendor', 'keys', 'license-private.pem'))) {
    t.skip('no private key on this machine (npm run vendor:keygen)');
    return;
  }
  const clock = { t: Date.now(), mono: 0 };
  const db = memoryDb();
  const shop = new License(db, { now: () => clock.t, mono: () => clock.mono, deviceTag: DEVICE, sidecarPaths: newSidecars(), vendor: { plans: [] } });
  const appId = shop.status().app_id;
  const ledger = path.join(SCRATCH, 'ledger.json');
  const tool = (...args) => execFileSync(process.execPath, [path.join(ROOT, 'vendor', 'voucher.cjs'), ...args, '--ledger', ledger], { encoding: 'utf8' });

  const made = JSON.parse(tool('--id', appId, '--plan', 'yearly', '--customer', 'Sharma Electronics', '--paid', '4999', '--json'));
  assert.equal(made.app_id, appId);
  shop.redeem(made.code, 'owner');
  assert.deepEqual([shop.status().state, shop.status().plan_label, shop.status().days_left >= 365], ['active', 'Yearly', true]);

  assert.match(tool('check', made.code), /Genuine voucher[\s\S]*Yearly \(12 months\)[\s\S]*Sharma Electronics/);
  assert.match(tool('list'), /Sharma Electronics[\s\S]*Yearly/);
  assert.equal(JSON.parse(fs.readFileSync(ledger, 'utf8')).vouchers.length, 1);

  // A mistyped App ID is caught before a useless voucher is made.
  const typo = appId.slice(0, -1) + (appId.endsWith('7') ? '8' : '7');
  assert.throws(() => execFileSync(process.execPath, [path.join(ROOT, 'vendor', 'voucher.cjs'), '--id', typo, '--ledger', ledger], { encoding: 'utf8', stdio: 'pipe' }),
    (e) => /typing mistake/.test(e.stderr));
});
