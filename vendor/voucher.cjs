#!/usr/bin/env node
/**
 * Seller tool – make voucher codes for your customers.   NEVER give this folder to anyone.
 *
 *   npm run voucher                 asks a few questions, then prints the voucher
 *   npm run voucher -- --id 7K3M-9QXD-4T2B --plan yearly --customer "Sharma Electronics" --paid 4999
 *   npm run voucher -- list         your customers and when each plan runs out
 *   npm run voucher -- check CODE   show what a voucher code contains
 *   npm run voucher -- help         every option
 *
 * Each voucher is saved in vendor/ledger.json (your private customer record).
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const codec = require('../backend/voucher-codec.js');

const root = path.resolve(__dirname, '..');
const DAY = codec.DAY_MS;
const DEFAULT_USE_WITHIN = 30;
const PLAN_MENU = ['monthly', 'quarterly', 'halfyear', 'yearly', 'trial'];
const BOOLEAN_FLAGS = new Set(['any-shop', 'any-computer', 'no-save', 'json', 'help']);

const HELP = `
Invoicer Pro – voucher tool

  npm run voucher                      answer a few questions
  npm run voucher -- [options]         make a voucher in one line
  npm run voucher -- list              customers and renewal dates
  npm run voucher -- check <code>      look inside a voucher code

Who it is for
  --id <App ID>          the 12-character App ID the shop sends you (7K3M-9QXD-4T2B)
  --any-computer         works on any computer of that shop (use if their App ID changed)
  --any-shop             a promo code that works once in EVERY shop. Share with care.

What it gives (choose one)
  --plan <name>          monthly | quarterly | halfyear | yearly | trial (7 more free days)
  --months <n>           any number of months
  --days <n>             any number of days
  --until <YYYY-MM-DD>   set the exact last day (also repairs a shop whose PC clock was wrong).
                         Add --plan to choose the plan name shown in the app.

For your records
  --customer <name>   --phone <number>   --paid <amount>   --note <text>

Other
  --use-within <days>    the shop must enter the code within this many days (default ${DEFAULT_USE_WITHIN})
  --no-save              do not write this voucher to the ledger
  --json                 print the result as JSON
`;

// ── Small helpers ────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { rest.push(a); continue; }
    const [name, inline] = a.slice(2).split(/=(.*)/s);
    if (BOOLEAN_FLAGS.has(name)) flags[name] = true;
    else if (inline !== undefined) flags[name] = inline;
    else if (i + 1 < argv.length) flags[name] = argv[++i];
    else fail(`--${name} needs a value.`);
  }
  return { flags, rest };
}

function fail(message) {
  console.error(`\n  ✖ ${message}\n`);
  process.exit(1);
}

const fmtDate = (ms) => new Date(ms).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtYmd = (ymd) => fmtDate(Date.parse(`${ymd}T00:00:00`));

function wholeNumber(value, label, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

function addMonths(ms, months) {
  const d = new Date(ms);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

// ── Keys and ledger ──────────────────────────────────────────────────────────
function loadKeys(flags) {
  const keyFile = path.resolve(flags.key || path.join(__dirname, 'keys', 'license-private.pem'));
  if (!fs.existsSync(keyFile)) {
    fail(`Your private key was not found (${path.relative(root, keyFile)}).\n    Create it once with:  npm run vendor:keygen\n    If you made it on another computer, copy that file here.`);
  }
  const privateKey = crypto.createPrivateKey(fs.readFileSync(keyFile, 'utf8'));
  const publicKey = crypto.createPublicKey(require('../backend/license-public-key.js'));
  const der = (k) => k.export({ type: 'spki', format: 'der' });
  if (!der(crypto.createPublicKey(privateKey)).equals(der(publicKey))) {
    fail('Your private key does not match the public key built into the app (backend/license-public-key.js).\n    Vouchers made now would be rejected. Run:  npm run vendor:keygen  to repair the public key file.');
  }
  return { privateKey, publicKey };
}

const ledgerFile = (flags) => path.resolve(flags.ledger || path.join(__dirname, 'ledger.json'));

function readLedger(flags) {
  try {
    const data = JSON.parse(fs.readFileSync(ledgerFile(flags), 'utf8'));
    return Array.isArray(data.vouchers) ? data : { version: 1, vouchers: [] };
  } catch (e) {
    if (e.code === 'ENOENT') return { version: 1, vouchers: [] };
    fail(`Could not read the ledger (${ledgerFile(flags)}): ${e.message}`);
  }
}

function writeLedger(flags, ledger) {
  const file = ledgerFile(flags);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(ledger, null, 2) + '\n');
  fs.renameSync(file + '.tmp', file);
}

// ── Questions (interactive mode) ─────────────────────────────────────────────
async function askAll(flags, ledger) {
  // Lines are queued as they arrive, so this works typed at a keyboard and with piped input.
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
  const lines = [];
  const waiting = [];
  let ended = false;
  rl.on('line', (line) => (waiting.length ? waiting.shift()(line) : lines.push(line)));
  rl.on('close', () => { ended = true; waiting.splice(0).forEach(resolve => resolve(null)); });
  rl.on('SIGINT', () => { console.log('\n  Cancelled. No voucher was made.'); process.exit(130); });
  const ask = async (question) => {
    process.stdout.write(question);
    const line = lines.length ? lines.shift() : ended ? null : await new Promise(resolve => waiting.push(resolve));
    if (line === null) fail('No answer given, so no voucher was made.  One-line form:  npm run voucher -- --id <App ID> --plan monthly');
    if (!process.stdin.isTTY) process.stdout.write(line + '\n');
    return line.trim();
  };
  console.log('\nInvoicer Pro – new voucher  (Ctrl+C to cancel)\n');
  try {
    let target;
    for (;;) {
      const text = await ask("Customer's App ID (shown in their app): ");
      try { target = codec.parseAppId(text); break; } catch (e) { console.log(`  ${e.message}`); }
    }
    flags.id = target.appId;
    const known = [...ledger.vouchers].reverse().find(v => v.install_id === target.installId && v.customer);
    if (known) console.log(`  Known customer: ${known.customer}${known.phone ? ` (${known.phone})` : ''}`);

    console.log('\nPlan:');
    PLAN_MENU.forEach((key, i) => {
      const p = codec.PLANS[key];
      console.log(`  ${i + 1}) ${p.label.padEnd(12)} ${key === 'trial' ? '7 more free days' : codec.describeAmount(p.kind, p.amount)}`);
    });
    console.log(`  ${PLAN_MENU.length + 1}) Other        choose a number of days`);
    for (;;) {
      const pick = Number((await ask(`Choose 1-${PLAN_MENU.length + 1} [1]: `)) || 1);
      if (PLAN_MENU[pick - 1]) { flags.plan = PLAN_MENU[pick - 1]; break; }
      if (pick === PLAN_MENU.length + 1) {
        const days = Number(await ask('How many days? '));
        if (Number.isInteger(days) && days >= 1 && days <= 3660) { flags.days = String(days); break; }
        console.log('  Enter a whole number of days, for example 45.');
      }
    }

    const name = await ask(`\nShop / customer name${known ? ` [${known.customer}]` : ''}: `);
    flags.customer = name || known?.customer || '';
    const phone = await ask(`Phone (optional)${known?.phone ? ` [${known.phone}]` : ''}: `);
    flags.phone = phone || known?.phone || '';
    flags.paid = await ask('Amount received (optional): ');
    flags.note = await ask('Note (optional): ');
  } finally {
    rl.close();
  }
}

// ── Make a voucher ───────────────────────────────────────────────────────────
function resolveGrant(flags) {
  const given = ['months', 'days', 'until'].filter(k => flags[k] !== undefined);
  if (given.length > 1) fail('Use only one of --months, --days and --until.');
  if (flags.plan !== undefined && !codec.PLANS[flags.plan]) {
    fail(`Unknown plan "${flags.plan}". Choose one of: ${Object.keys(codec.PLANS).filter(k => k !== 'custom').join(', ')}.`);
  }
  if (given[0] === 'until') {
    let day;
    try { day = codec.ymdToDay(flags.until); } catch (e) { fail(`--until: ${e.message}`); }
    if (day < 1 || day > 65535) fail('--until: that date is out of range.');
    return { kind: 'until', amount: day, plan: flags.plan || 'custom' };
  }
  if (given[0] === 'months') return { kind: 'months', amount: wholeNumber(flags.months, '--months', 1, 600), plan: flags.plan || 'custom' };
  if (given[0] === 'days')   return { kind: 'days',   amount: wholeNumber(flags.days, '--days', 1, 3660),   plan: flags.plan || 'custom' };
  const plan = flags.plan || 'monthly';
  if (plan === 'custom') fail('For a custom plan, say how long: --days <n>, --months <n> or --until <date>.');
  return { kind: codec.PLANS[plan].kind, amount: codec.PLANS[plan].amount, plan };
}

async function createVoucher(flags) {
  const ledger = readLedger(flags);
  const { privateKey, publicKey } = loadKeys(flags);

  if (!flags.id && !flags['any-shop']) await askAll(flags, ledger);

  let target = null;
  if (flags['any-shop']) {
    if (flags.id) fail('Use either --id (one shop) or --any-shop (every shop), not both.');
  } else {
    try { target = codec.parseAppId(flags.id); } catch (e) { fail(e.message); }
  }

  const grant = resolveGrant(flags);
  const maxWindow = target ? 255 : codec.MAX_OPEN_WINDOW;
  const window = wholeNumber(flags['use-within'] ?? DEFAULT_USE_WITHIN, '--use-within', 1, maxWindow);

  const used = new Set(ledger.vouchers.map(v => v.serial));
  let serial;
  do { serial = crypto.randomBytes(4).readUInt32BE(0); } while (serial === 0 || used.has(serial));

  const issuedAt = Date.now();
  const issuedDay = codec.dayOf(issuedAt);
  const payload = codec.encodePayload({
    ...grant, serial, issuedDay, window,
    installId: target ? target.installId : null,
    deviceTag: target && !flags['any-computer'] ? target.deviceTag : null,
  });
  const code = codec.packVoucher(payload, crypto.sign(null, codec.signedBytes(payload), privateKey));

  // Read it back exactly as the app will, so a broken voucher never reaches a customer.
  const back = codec.readVoucher(code, publicKey);
  if (back.serial !== serial || back.kind !== grant.kind || back.amount !== grant.amount) fail('Internal error: the voucher did not verify.');

  const entry = {
    serial,
    issued_at: new Date(issuedAt).toISOString(),
    app_id: target ? target.appId : 'ANY SHOP',
    install_id: target ? target.installId : null,
    device_tag: target && !flags['any-computer'] ? target.deviceTag : null,
    customer: String(flags.customer || '').trim(),
    phone: String(flags.phone || '').trim(),
    plan: grant.plan, kind: grant.kind, amount: grant.amount,
    use_within_days: window,
    paid: String(flags.paid || '').trim(),
    note: String(flags.note || '').trim(),
    code,
  };
  if (!flags['no-save']) {
    ledger.vouchers.push(entry);
    writeLedger(flags, ledger);
  }

  const useBy = codec.dayToYmd(issuedDay + window);
  const what = `${codec.planLabel(grant.plan)} (${codec.describeAmount(grant.kind, grant.amount)})`;
  if (flags.json) {
    console.log(JSON.stringify({ ...entry, use_by: useBy, saved: !flags['no-save'] }, null, 2));
    return;
  }

  const lines = code.match(/.{1,54}/g).map(l => l.replace(/-$/, ''));
  console.log(`
  ✔ Voucher created

    For       : ${entry.customer || '(no name given)'}${entry.phone ? `  ·  ${entry.phone}` : ''}
    App ID    : ${entry.app_id}${target && flags['any-computer'] ? '  (any computer of this shop)' : ''}
    Gives     : ${what}
    Use by    : ${fmtYmd(useBy)}  (within ${window} days)
    Received  : ${entry.paid || '-'}
    Serial    : ${serial}${flags['no-save'] ? '   (not saved to the ledger)' : ''}

  ──────── copy from here and send to the customer ────────
Invoicer Pro voucher – ${what}

${lines.join('\n')}

To use it: open Invoicer Pro, go to Subscription (or the lock screen), paste this code and press Activate. ${target ? 'It works only in your shop' : 'It works once per shop'} and must be used by ${fmtYmd(useBy)}.
  ──────────────────────────────────────────────────────────
${target ? '' : '\n  ⚠ This code works in ANY shop (once each) until the use-by date. Only share it where you mean to.\n'}`);
}

// ── List customers ───────────────────────────────────────────────────────────
function listCustomers(flags) {
  const { vouchers } = readLedger(flags);
  if (!vouchers.length) {
    console.log('\n  No vouchers yet. Make the first one with:  npm run voucher\n');
    return;
  }
  const shops = new Map();
  for (const v of [...vouchers].sort((a, b) => a.issued_at.localeCompare(b.issued_at))) {
    const key = v.install_id || 'ANY SHOP';
    const s = shops.get(key) || { key, customer: '', phone: '', appIds: new Set(), count: 0, until: null, last: null };
    if (v.customer) s.customer = v.customer;
    if (v.phone) s.phone = v.phone;
    s.appIds.add(v.app_id);
    s.count++;
    s.last = v;
    // Estimate: time is added on top of what was left, counted from the day of issue.
    const issued = Date.parse(v.issued_at);
    if (v.install_id) {
      if (v.kind === 'until') s.until = Date.parse(`${codec.dayToYmd(v.amount)}T23:59:59`);
      else {
        const base = Math.max(issued, s.until || 0);
        s.until = v.kind === 'months' ? addMonths(base, v.amount) : base + v.amount * DAY;
      }
    }
    shops.set(key, s);
  }

  const now = Date.now();
  const rows = [...shops.values()].sort((a, b) => (a.until ?? Infinity) - (b.until ?? Infinity)).map(s => {
    const left = s.until === null ? null : Math.ceil((s.until - now) / DAY);
    const due = left === null ? '' : left < 0 ? 'EXPIRED' : left <= 7 ? `DUE in ${left}d` : `${left} days`;
    return [
      s.customer || '(no name)', s.phone || '-', [...s.appIds].pop() + (s.appIds.size > 1 ? ` (+${s.appIds.size - 1})` : ''),
      codec.planLabel(s.last.plan), String(s.count), s.until === null ? '-' : fmtDate(s.until), due,
    ];
  });
  const head = ['Customer', 'Phone', 'App ID', 'Last plan', 'Vouchers', 'Valid until*', 'Status'];
  const width = head.map((h, i) => Math.max(h.length, ...rows.map(r => r[i].length)));
  const line = (r) => '  ' + r.map((c, i) => c.padEnd(width[i])).join('   ');
  console.log('\n' + line(head));
  console.log('  ' + width.map(w => '─'.repeat(w)).join('   '));
  rows.forEach(r => console.log(line(r)));
  console.log(`\n  ${vouchers.length} voucher${vouchers.length === 1 ? '' : 's'} issued to ${shops.size} customer${shops.size === 1 ? '' : 's'}.`);
  console.log('  * Estimated from the day each voucher was issued; the shop may have entered it a little later.');
  console.log('    "(+1)" after an App ID means the shop has asked from more than one computer.\n');
}

// ── Check a code ─────────────────────────────────────────────────────────────
function checkVoucher(flags, text) {
  if (!codec.normalize(text)) fail('Paste the voucher code after "check".');
  const publicKey = crypto.createPublicKey(require('../backend/license-public-key.js'));
  let v;
  try { v = codec.readVoucher(text, publicKey); }
  catch (e) {
    fail(e.reason === 'length'
      ? `That is ${codec.normalize(text).length} characters; a voucher has ${codec.CODE_LEN}. Part of the code is missing.`
      : 'That is not a genuine voucher for this app (mistyped, or made with a different key).');
  }
  const entry = readLedger(flags).vouchers.find(x => x.serial === v.serial);
  console.log(`
  ✔ Genuine voucher

    Gives     : ${codec.planLabel(v.plan)} (${codec.describeAmount(v.kind, v.amount)})
    For       : ${v.installId ? `shop ${v.installId}` : 'ANY shop'}${v.deviceTag === null ? ', any computer' : ''}
    Issued    : ${fmtYmd(v.issuedOn)}
    Use by    : ${v.window ? fmtYmd(codec.dayToYmd(v.issuedDay + v.window)) : 'no limit'}
    Serial    : ${v.serial}
    Ledger    : ${entry ? `${entry.customer || '(no name)'}${entry.paid ? `, received ${entry.paid}` : ''}` : 'not in your ledger'}
`);
}

// ── Main ─────────────────────────────────────────────────────────────────────
(async () => {
  const { flags, rest } = parseArgs(process.argv.slice(2));
  const command = rest[0] || 'new';
  if (flags.help || command === 'help') { console.log(HELP); return; }
  if (command === 'list') return listCustomers(flags);
  if (command === 'check') return checkVoucher(flags, rest.slice(1).join(''));
  if (command === 'new') return createVoucher(flags);
  fail(`Unknown command "${command}".  Try:  npm run voucher -- help`);
})().catch((e) => fail(e.message));
