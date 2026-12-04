/**
 * voucher-codec.js – the App ID and voucher formats, shared by the app and
 * by the seller's voucher tool (vendor/voucher.cjs).
 *
 *   App ID   12 characters   7K3M-9QXD-4T2B
 *            = shop (8) + computer (3) + check character (1)
 *   Voucher  135 characters in groups of five
 *            = 20-byte payload + 64-byte Ed25519 signature
 *
 * There are no secrets in this file. A voucher can only be CREATED with the
 * seller's private key (vendor/keys/, never shipped) and is CHECKED here with
 * the public key that is built into the app.
 */
'use strict';
const crypto = require('crypto');

// Crockford base32: no I, L, O or U, so codes survive being read out or typed.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const DAY_MS = 86400000;
const EPOCH_DAY = Date.UTC(2024, 0, 1) / DAY_MS; // voucher dates are days since 2024-01-01 (UTC)
const SIGN_CONTEXT = Buffer.from('invoicer-pro/voucher/v1\n');
const PAYLOAD_LEN = 20;
const SIG_LEN = 64;
const CODE_LEN = Math.ceil(((PAYLOAD_LEN + SIG_LEN) * 8) / 5); // 135
const ANY_DEVICE = 0xffff;
const ANY_INSTALL = '00000000';
/** A voucher that works in any shop must be used within this many days of issue. */
const MAX_OPEN_WINDOW = 90;

const KIND_CODES = { days: 1, months: 2, until: 3 };
const KIND_NAMES = { 1: 'days', 2: 'months', 3: 'until' };

/** Plans the seller can issue. `kind`/`amount` are what the voucher adds. */
const PLANS = {
  custom:    { code: 0, label: 'Custom' },
  trial:     { code: 1, label: 'Free trial',  kind: 'days',   amount: 7 },
  monthly:   { code: 2, label: 'Monthly',     kind: 'months', amount: 1 },
  quarterly: { code: 3, label: 'Quarterly',   kind: 'months', amount: 3 },
  halfyear:  { code: 4, label: 'Half-yearly', kind: 'months', amount: 6 },
  yearly:    { code: 5, label: 'Yearly',      kind: 'months', amount: 12 },
};
const PLAN_BY_CODE = Object.fromEntries(Object.entries(PLANS).map(([k, p]) => [p.code, k]));
const planLabel = (plan) => PLANS[plan]?.label || PLANS.custom.label;

class VoucherError extends Error {
  /** @param {'length'|'format'|'signature'|'content'} reason */
  constructor(reason, message) { super(message || reason); this.reason = reason; }
}

// ── Base32 ───────────────────────────────────────────────────────────────────
function b32encode(buf) {
  let out = '', acc = 0, bits = 0;
  for (const byte of buf) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(acc >>> bits) & 31]; }
    acc &= (1 << bits) - 1;
  }
  if (bits) out += ALPHABET[(acc << (5 - bits)) & 31];
  return out;
}

function b32decode(text, byteLength) {
  const out = [];
  let acc = 0, bits = 0;
  for (const ch of text) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error('Unexpected character.');
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((acc >>> bits) & 255); acc &= (1 << bits) - 1; }
  }
  if (acc !== 0) throw new Error('Unexpected padding.');
  if (byteLength !== undefined && out.length !== byteLength) throw new Error('Unexpected length.');
  return Buffer.from(out);
}

/** Tidy up what a person typed or pasted: spaces, dashes, line breaks, lower case, O/I/L mix-ups. */
function normalize(text) {
  return String(text ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}

const group = (raw, size) => raw.match(new RegExp(`.{1,${size}}`, 'g'))?.join('-') || '';

// ── Dates ────────────────────────────────────────────────────────────────────
/** Day number (since 2024-01-01) of a UTC timestamp. */
const dayOf = (ms) => Math.floor(ms / DAY_MS) - EPOCH_DAY;
/** UTC midnight (ms) at the start of a day number. */
const dayStart = (day) => (day + EPOCH_DAY) * DAY_MS;
/** Day number → 'YYYY-MM-DD'. */
const dayToYmd = (day) => new Date(dayStart(day)).toISOString().slice(0, 10);
/** 'YYYY-MM-DD' → day number (throws on anything that is not a real calendar date). */
function ymdToDay(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  const ms = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  if (!m || new Date(ms).toISOString().slice(0, 10) !== ymd) throw new Error('Use a date like 2027-03-31.');
  return dayOf(ms);
}

// ── App ID ───────────────────────────────────────────────────────────────────
const checkChar = (body) =>
  ALPHABET[crypto.createHash('sha256').update('invoicer-pro/app-id\n' + body).digest()[0] & 31];

/** A fresh random shop identity (8 characters). */
function newInstallId() {
  for (;;) {
    const id = b32encode(crypto.randomBytes(5));
    if (id !== ANY_INSTALL) return id;
  }
}
const isInstallId = (v) => typeof v === 'string' && v.length === 8 && v !== ANY_INSTALL && [...v].every(c => ALPHABET.includes(c));

/** @param {string} installId 8 chars  @param {number} deviceTag 0..32767 */
function makeAppId(installId, deviceTag) {
  const body = installId + ALPHABET[(deviceTag >>> 10) & 31] + ALPHABET[(deviceTag >>> 5) & 31] + ALPHABET[deviceTag & 31];
  return group(body + checkChar(body), 4);
}

/** Parse what the customer sent. Throws a plain Error with a message fit to show the seller. */
function parseAppId(text) {
  const raw = normalize(text);
  if (raw.length !== 12 || [...raw].some(c => !ALPHABET.includes(c))) {
    throw new Error('An App ID has 12 letters and digits, like 7K3M-9QXD-4T2B.');
  }
  if (checkChar(raw.slice(0, 11)) !== raw[11]) {
    throw new Error('That App ID has a typing mistake in it. Please check it with the customer.');
  }
  const installId = raw.slice(0, 8);
  if (!isInstallId(installId)) throw new Error('That App ID is not valid.');
  const at = (i) => ALPHABET.indexOf(raw[i]);
  return { appId: group(raw, 4), installId, deviceTag: (at(8) << 10) | (at(9) << 5) | at(10) };
}

// ── Voucher payload ──────────────────────────────────────────────────────────
/**
 * @param {{kind:'days'|'months'|'until', amount:number, serial:number, issuedDay:number,
 *          window:number, plan:string, installId:string|null, deviceTag:number|null}} v
 *   installId null = any shop, deviceTag null = any computer.
 */
function encodePayload(v) {
  const b = Buffer.alloc(PAYLOAD_LEN);
  b[0] = 1;
  b[1] = KIND_CODES[v.kind];
  b.writeUInt16BE(v.amount, 2);
  b.writeUInt32BE(v.serial, 4);
  b.writeUInt16BE(v.issuedDay, 8);
  b[10] = v.window;
  b[11] = (PLANS[v.plan] || PLANS.custom).code;
  b32decode(v.installId || ANY_INSTALL, 5).copy(b, 12);
  b.writeUInt16BE(v.deviceTag ?? ANY_DEVICE, 17);
  return b;
}

function decodePayload(b) {
  const kind = KIND_NAMES[b[1]];
  const amount = b.readUInt16BE(2);
  if (b[0] !== 1 || !kind || amount < 1) throw new VoucherError('content');
  const installId = b32encode(b.subarray(12, 17));
  const deviceTag = b.readUInt16BE(17);
  const issuedDay = b.readUInt16BE(8);
  return {
    kind, amount,
    serial: b.readUInt32BE(4),
    issuedDay, issuedOn: dayToYmd(issuedDay),
    window: b[10],
    plan: PLAN_BY_CODE[b[11]] || 'custom',
    installId: installId === ANY_INSTALL ? null : installId,
    deviceTag: deviceTag === ANY_DEVICE ? null : deviceTag,
  };
}

/** The exact bytes the seller signs. */
const signedBytes = (payload) => Buffer.concat([SIGN_CONTEXT, payload]);

/** Payload + signature → the code the customer types (groups of five). */
const packVoucher = (payload, signature) => group(b32encode(Buffer.concat([payload, signature])), 5);

/**
 * Check a voucher code against the public key and return what it contains.
 * Throws VoucherError when the code is incomplete, mistyped or not genuine.
 */
function readVoucher(text, publicKey) {
  const raw = normalize(text);
  if (raw.length !== CODE_LEN) throw new VoucherError('length');
  let bytes;
  try { bytes = b32decode(raw, PAYLOAD_LEN + SIG_LEN); } catch { throw new VoucherError('format'); }
  const payload = bytes.subarray(0, PAYLOAD_LEN);
  let genuine = false;
  try { genuine = crypto.verify(null, signedBytes(payload), publicKey, bytes.subarray(PAYLOAD_LEN)); } catch { /* not genuine */ }
  if (!genuine) throw new VoucherError('signature');
  return decodePayload(payload);
}

/** "1 month", "12 months", "7 days", "until 2027-03-31". */
function describeAmount(kind, amount) {
  if (kind === 'until') return `until ${dayToYmd(amount)}`;
  const unit = kind === 'months' ? 'month' : 'day';
  return `${amount} ${unit}${amount === 1 ? '' : 's'}`;
}

module.exports = {
  ALPHABET, DAY_MS, CODE_LEN, MAX_OPEN_WINDOW, PLANS, planLabel, VoucherError,
  b32encode, b32decode, normalize, group,
  dayOf, dayStart, dayToYmd, ymdToDay,
  newInstallId, isInstallId, makeAppId, parseAppId,
  encodePayload, decodePayload, signedBytes, packVoucher, readVoucher, describeAmount,
};
