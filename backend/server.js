/**
 * server.js – Invoicer Pro REST API
 *
 * Modules (all under /api):
 *   auth       – login / logout / profile / password
 *   license    – subscription status, voucher activation
 *   admin      – users & roles, settings, audit log, backup/restore (admin)
 *   sales      – customers, invoices, payments                   (admin, sales)
 *   inventory  – products, stock ledger, suppliers, POs          (admin, inventory)
 *   reports    – dashboard, sales & inventory reports            (role-scoped)
 *
 * In production (`npm run build` then `npm run serve`) it also serves ../dist.
 *
 * Used two ways:
 *   node backend/server.js              – standalone (PORT, HOST, DB_PATH env vars)
 *   require('./server').start({...})    – embedded in the Electron desktop app
 */
const fs      = require('fs');
const path    = require('path');
const express = require('express');
const cors    = require('cors');
const { initDB } = require('./db');
const { HttpError, makeHelpers } = require('./lib');
const { License } = require('./license');
const { startAutoBackup } = require('./backup');

const DIST = path.join(__dirname, '..', 'dist');

// What still works while the subscription has run out: signing in, entering a voucher,
// and taking a backup. A shop can always get its data out, and nothing is deleted.
const OPEN_WHEN_LOCKED = [
  [null,   /^\/auth\//],
  [null,   /^\/license\//],
  ['GET',  /^\/settings$/],
  ['GET',  /^\/backup$/],
  ['POST', /^\/restore$/],
];

/**
 * Start the API (and static frontend if built).
 * @param {{port?: number, host?: string, standalone?: boolean, licenseOptions?: object}} opts
 *   licenseOptions is for automated tests only (fake clock, test signing key).
 * @returns {Promise<{server: import('http').Server, port: number, db: object, license: License}>}
 */
async function start({ port = Number(process.env.PORT) || 3001, host = process.env.HOST || '127.0.0.1', standalone = false, licenseOptions } = {}) {
  const db = await initDB();
  const license = new License(db, licenseOptions);

  const helpers = { ...makeHelpers(db), license };
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  // Basic security headers (no extra dependency needed).
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // Subscription gate: once the trial or paid time is over, everything else answers 402.
  app.use('/api', (req, res, next) => {
    if (!license.isLocked()) { license.touch(); return next(); }
    if (OPEN_WHEN_LOCKED.some(([method, route]) => (!method || method === req.method) && route.test(req.path))) return next();
    res.status(402).json({ error: 'Your subscription has ended. Enter a voucher code to continue.', code: 'LICENSE_REQUIRED' });
  });

  app.use('/api/auth', require('./routes/auth')(db, helpers));
  app.use('/api',      require('./routes/license')(db, helpers));
  app.use('/api',      require('./routes/admin')(db, helpers));
  app.use('/api',      require('./routes/sales')(db, helpers));
  app.use('/api',      require('./routes/inventory')(db, helpers));
  app.use('/api',      require('./routes/reports')(db, helpers));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // Serve the built frontend if present (SPA fallback to index.html).
  if (fs.existsSync(path.join(DIST, 'index.html'))) {
    let html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
    // Desktop/self-hosted installs have no marketing site: tell the SPA so it opens on sign-in.
    if (process.env.INVOICER_APP_MODE === 'desktop') {
      html = html.replace('<head>', '<head>\n    <meta name="invoicer-mode" content="desktop" />');
    }
    app.use(express.static(DIST, { index: false, maxAge: '1h' }));
    app.get('*', (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(html));
  }

  // Central error handler
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That file is too large.' });
    if (/UNIQUE constraint failed/.test(err.message)) return res.status(409).json({ error: 'That record already exists.' });
    console.error('[API]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  // Purge expired sessions hourly.
  setInterval(() => db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run(), 3600_000).unref();

  // Keep a daily copy of the data in the "backups" folder next to the database.
  startAutoBackup(db);

  if (standalone) {
    const shutdown = () => { try { db.saveNow(); } catch (_) {} process.exit(0); };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }

  const server = await new Promise((resolve, reject) => {
    const s = app.listen(port, host, () => resolve(s));
    s.once('error', reject);
  });
  const actualPort = server.address().port;
  console.log(`\n✅ Invoicer Pro API  →  http://localhost:${actualPort}`);
  return { server, port: actualPort, db, license };
}

module.exports = { start };

if (require.main === module) {
  start({ standalone: true }).catch((e) => {
    console.error('[Server] Failed to start:', e.message);
    process.exit(1);
  });
}
