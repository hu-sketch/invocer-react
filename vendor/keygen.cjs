#!/usr/bin/env node
/**
 * Seller tool – create the key pair that signs voucher codes.   npm run vendor:keygen
 *
 *   vendor/keys/license-private.pem   PRIVATE. Only you may have this file. Whoever has it can
 *                                     make free vouchers. Back it up somewhere safe: if you lose
 *                                     it you cannot make vouchers for the apps you already sold.
 *   backend/license-public-key.js     PUBLIC. Built into the app so it can check your vouchers.
 *
 * Run it once. It never replaces an existing key unless you pass --force, because a new key
 * means every installer you already gave out would stop accepting your vouchers.
 */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const KEY_DIR = path.join(__dirname, 'keys');
const PRIVATE_FILE = path.join(KEY_DIR, 'license-private.pem');
const PUBLIC_FILE = path.join(root, 'backend', 'license-public-key.js');

const publicPemOf = (privatePem) =>
  crypto.createPublicKey(crypto.createPrivateKey(privatePem)).export({ type: 'spki', format: 'pem' });

const fingerprint = (publicPem) =>
  crypto.createHash('sha256').update(crypto.createPublicKey(publicPem).export({ type: 'spki', format: 'der' }))
    .digest('hex').slice(0, 16).match(/.{4}/g).join('-');

function writePublicFile(publicPem) {
  fs.writeFileSync(PUBLIC_FILE,
    '/**\n' +
    ' * The PUBLIC half of the voucher-signing key (made by `npm run vendor:keygen`).\n' +
    ' * It can only CHECK vouchers, never create them, so it is safe to ship and to commit.\n' +
    ' * Do not edit: installers built with a different key reject your vouchers.\n' +
    ' */\n' +
    `module.exports = \`${publicPem}\`;\n`);
}

const force = process.argv.includes('--force');

if (fs.existsSync(PRIVATE_FILE) && !force) {
  const publicPem = publicPemOf(fs.readFileSync(PRIVATE_FILE, 'utf8'));
  let built = null;
  try { built = fs.readFileSync(PUBLIC_FILE, 'utf8'); } catch { /* missing */ }
  if (!built || !built.includes(publicPem.trim())) {
    writePublicFile(publicPem);
    console.log('Re-created backend/license-public-key.js from your existing private key.');
  }
  console.log(`You already have a signing key (fingerprint ${fingerprint(publicPem)}). Nothing changed.`);
  console.log(`Private key: ${path.relative(root, PRIVATE_FILE)}`);
  process.exit(0);
}

if (fs.existsSync(PRIVATE_FILE)) {
  const keep = `${PRIVATE_FILE}.replaced-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.renameSync(PRIVATE_FILE, keep);
  console.log(`--force: your previous key was kept as ${path.relative(root, keep)}`);
  console.log('         Installers built with the OLD key will NOT accept vouchers made with the new one.');
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });

fs.mkdirSync(KEY_DIR, { recursive: true });
fs.writeFileSync(PRIVATE_FILE, privatePem, { mode: 0o600 });
writePublicFile(publicPem);

console.log(`
New voucher-signing key created (fingerprint ${fingerprint(publicPem)}).

  PRIVATE key : ${path.relative(root, PRIVATE_FILE)}
                Keep it secret. Copy it to a pen drive or a private cloud folder as a backup.
  PUBLIC key  : ${path.relative(root, PUBLIC_FILE)}  (built into the app)

Next: build the installer (npm run dist:win), then make vouchers with:  npm run voucher
`);
