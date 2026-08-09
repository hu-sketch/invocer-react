/**
 * server.js – Invoicer Pro REST API
 * Uses sql.js (pure WebAssembly SQLite) – no native compilation required.
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const express = require('express');
const cors    = require('cors');
const path    = require('path');
const { initDB } = require('./db');
const { generateOTP, storeOTP, verifyOTP, generateToken, validateToken, sendSMS } = require('./otp');

const PORT = process.env.PORT || 3001;

// ── Helpers ──────────────────────────────────────────────────────────────────
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function send(res, data, status = 200)  { res.status(status).json(data); }
function err(res, msg, status = 400)    { res.status(status).json({ error: msg }); }

// ── Bootstrap: init DB first, then attach routes and start listening ──────────
async function start() {
  let db;
  try {
    db = await initDB();
  } catch (e) {
    console.error('[DB] Failed to initialise database:', e.message);
    process.exit(1);
  }

  const app = express();
  app.use(cors({
    origin: process.env.RENDER_EXTERNAL_URL
      ? [process.env.RENDER_EXTERNAL_URL]
      : ['http://localhost:5173', 'http://127.0.0.1:5173'],
  }));
  app.use(express.json());

  // ════════════════════════════════════════════════════════════════════════
  //  AUTH
  // ════════════════════════════════════════════════════════════════════════

  // POST /api/auth/login
  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return err(res, 'Username and password required.');

    const user = db.prepare('SELECT * FROM users WHERE username = ? AND password = ?')
                   .get(username, password);

    if (!user) return err(res, 'Invalid username or password.', 401);
    send(res, { username: user.username, name: user.name });
  });

  // POST /api/auth/send-otp
  app.post('/api/auth/send-otp', async (req, res) => {
    const { phone } = req.body;
    if (!phone || !/^\d{10}$/.test(phone)) return err(res, 'Enter a valid 10-digit phone number.');

    try {
      const otp = generateOTP();
      storeOTP(phone, otp);
      await sendSMS(phone, otp);
      send(res, { message: 'OTP sent successfully.' });
    } catch (e) {
      err(res, e.message);
    }
  });

  // POST /api/auth/verify-otp
  app.post('/api/auth/verify-otp', (req, res) => {
    const { phone, otp } = req.body;
    if (!phone || !otp) return err(res, 'Phone and OTP are required.');

    try {
      verifyOTP(phone, otp);
      const token = generateToken(phone);
      send(res, { message: 'Phone verified successfully.', otpToken: token });
    } catch (e) {
      err(res, e.message);
    }
  });

  // POST /api/auth/register
  app.post('/api/auth/register', (req, res) => {
    const { username, password, name, phone, otpToken } = req.body;
    if (!username || !password) return err(res, 'Username and password required.');
    if (password.length < 4)   return err(res, 'Password must be at least 4 characters.');
    if (!phone || !/^\d{10}$/.test(phone)) return err(res, 'A verified phone number is required.');

    // Verify OTP token
    if (!otpToken || !validateToken(otpToken, phone)) {
      return err(res, 'Phone number not verified. Please complete OTP verification.', 403);
    }

    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) return err(res, 'Username already exists.', 409);

    db.prepare('INSERT INTO users (username, password, name, phone) VALUES (?, ?, ?, ?)')
      .run(username, password, name || '', phone);

    send(res, { message: 'Account created successfully.' }, 201);
  });

  // PUT /api/auth/change-password
  app.put('/api/auth/change-password', (req, res) => {
    const { username, oldPassword, newPassword } = req.body;
    if (!username || !oldPassword || !newPassword) return err(res, 'All fields are required.');
    if (newPassword.length < 4) return err(res, 'Password must be at least 4 characters.');

    const user = db.prepare('SELECT * FROM users WHERE username = ? AND password = ?')
                   .get(username, oldPassword);
    if (!user) return err(res, 'Current password is incorrect.', 401);

    db.prepare('UPDATE users SET password = ? WHERE username = ?').run(newPassword, username);
    send(res, { message: 'Password updated successfully.' });
  });

  // POST /api/auth/forgot-send-otp  (verify username+phone match, then send OTP)
  app.post('/api/auth/forgot-send-otp', async (req, res) => {
    const { username, phone } = req.body;
    if (!username || !phone) return err(res, 'Username and phone number are required.');
    if (!/^\d{10}$/.test(phone)) return err(res, 'Enter a valid 10-digit phone number.');

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user) return err(res, 'Username not found.', 404);
    if (user.phone !== phone) return err(res, 'Phone number does not match the account.', 403);

    try {
      const otp = generateOTP();
      storeOTP(phone, otp);
      await sendSMS(phone, otp);
      send(res, { message: 'OTP sent successfully.' });
    } catch (e) {
      err(res, e.message);
    }
  });

  // PUT /api/auth/reset-password  (forgot-password – requires OTP verification)
  app.put('/api/auth/reset-password', (req, res) => {
    const { username, newPassword, phone, otpToken } = req.body;
    if (!username || !newPassword) return err(res, 'Username and new password required.');
    if (newPassword.length < 4)    return err(res, 'Password must be at least 4 characters.');
    if (!phone || !otpToken)       return err(res, 'Phone verification is required.');

    // Verify OTP token
    if (!validateToken(otpToken, phone)) {
      return err(res, 'Phone not verified. Please complete OTP verification.', 403);
    }

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user) return err(res, 'Username not found.', 404);
    if (user.phone !== phone) return err(res, 'Phone number does not match the account.', 403);

    db.prepare('UPDATE users SET password = ? WHERE username = ?').run(newPassword, username);
    send(res, { message: 'Password reset successfully.' });
  });

  // ════════════════════════════════════════════════════════════════════════
  //  INVENTORY
  // ════════════════════════════════════════════════════════════════════════

  // GET /api/inventory
  app.get('/api/inventory', (req, res) => {
    const rows = db.prepare('SELECT * FROM inventory ORDER BY name ASC').all();
    send(res, rows);
  });

  // POST /api/inventory  (upsert by name)
  app.post('/api/inventory', (req, res) => {
    const { name, price, qty } = req.body;
    if (!name)                      return err(res, 'Item name is required.');
    if (!price || Number(price) <= 0) return err(res, 'Enter a valid price.');
    if (qty === undefined || Number(qty) < 0) return err(res, 'Enter a valid quantity.');

    // Upsert: same name → update price, add qty
    const existing = db.prepare('SELECT * FROM inventory WHERE LOWER(name) = LOWER(?)').get(name);
    if (existing) {
      db.prepare(`UPDATE inventory SET price = ?, qty = qty + ?, updated_at = datetime('now') WHERE id = ?`)
        .run(Number(price), Number(qty), existing.id);
      return send(res, db.prepare('SELECT * FROM inventory WHERE id = ?').get(existing.id));
    }

    const id = uid();
    db.prepare('INSERT INTO inventory (id, name, price, qty) VALUES (?, ?, ?, ?)')
      .run(id, name, Number(price), Number(qty));
    send(res, db.prepare('SELECT * FROM inventory WHERE id = ?').get(id), 201);
  });

  // PUT /api/inventory/:id
  app.put('/api/inventory/:id', (req, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM inventory WHERE id = ?').get(id);
    if (!existing) return err(res, 'Item not found.', 404);

    const { name, price, qty } = req.body;
    db.prepare(`UPDATE inventory SET name = ?, price = ?, qty = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(
        name  !== undefined ? name  : existing.name,
        price !== undefined ? Number(price) : existing.price,
        qty   !== undefined ? Number(qty)   : existing.qty,
        id
      );
    send(res, db.prepare('SELECT * FROM inventory WHERE id = ?').get(id));
  });

  // DELETE /api/inventory/:id
  app.delete('/api/inventory/:id', (req, res) => {
    const { id } = req.params;
    if (!db.prepare('SELECT id FROM inventory WHERE id = ?').get(id))
      return err(res, 'Item not found.', 404);
    db.prepare('DELETE FROM inventory WHERE id = ?').run(id);
    send(res, { message: 'Item deleted.' });
  });

  // ════════════════════════════════════════════════════════════════════════
  //  INVOICES
  // ════════════════════════════════════════════════════════════════════════

  function withItems(invoice) {
    return {
      ...invoice,
      items: db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(invoice.id),
    };
  }

  // GET /api/invoices
  app.get('/api/invoices', (req, res) => {
    const invoices = db.prepare('SELECT * FROM invoices ORDER BY date_iso DESC').all();
    send(res, invoices.map(withItems));
  });

  // GET /api/invoices/report?from=YYYY-MM-DD&to=YYYY-MM-DD
  app.get('/api/invoices/report', (req, res) => {
    const { from, to } = req.query;
    let sql    = 'SELECT * FROM invoices';
    const args = [];

    if (from && to) {
      sql += ' WHERE date_iso >= ? AND date_iso <= ?';
      args.push(from, to + 'T23:59:59');
    } else if (from) {
      sql += ' WHERE date_iso >= ?';
      args.push(from);
    } else if (to) {
      sql += ' WHERE date_iso <= ?';
      args.push(to + 'T23:59:59');
    }
    sql += ' ORDER BY date_iso DESC';

    const invoices = db.prepare(sql).all(...args);
    send(res, invoices.map(withItems));
  });

  // POST /api/invoices  (transactional: validate stock → deduct → insert)
  app.post('/api/invoices', (req, res) => {
    const { customer, items } = req.body;
    if (!customer)      return err(res, 'Customer name is required.');
    if (!items?.length) return err(res, 'Invoice must have at least one item.');

    const saveInvoice = db.transaction(() => {
      // 1. Validate stock
      for (const it of items) {
        const inv = db.prepare('SELECT * FROM inventory WHERE id = ?').get(it.id);
        if (!inv)          throw new Error(`Item "${it.name}" not found in inventory.`);
        if (inv.qty < it.qty) throw new Error(`Insufficient stock for "${inv.name}" (have ${inv.qty}, need ${it.qty}).`);
      }

      // 2. Deduct stock
      for (const it of items) {
        db.prepare(`UPDATE inventory SET qty = qty - ?, updated_at = datetime('now') WHERE id = ?`)
          .run(it.qty, it.id);
      }

      // 3. Build invoice header
      const total   = items.reduce((s, i) => s + i.qty * i.price, 0);
      const id      = uid();
      const now     = new Date();
      const dateISO = now.toISOString();
      const dateFmt = now.toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      });

      // 4. Auto-generate ref (max existing + 1)
      const lastRef = db.prepare("SELECT ref FROM invoices ORDER BY date_iso DESC LIMIT 1").get();
      let nextNum = 1;
      if (lastRef?.ref?.startsWith('INV-')) {
        nextNum = parseInt(lastRef.ref.split('-')[1], 10) + 1;
      }
      const ref = 'INV-' + String(nextNum).padStart(4, '0');

      db.prepare('INSERT INTO invoices (id, ref, customer, total, date_iso, date_display) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, ref, customer, total, dateISO, dateFmt);

      for (const it of items) {
        db.prepare('INSERT INTO invoice_items (invoice_id, item_name, price, qty) VALUES (?, ?, ?, ?)')
          .run(id, it.name, it.price, it.qty);
      }

      return db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    });

    try {
      const invoice = saveInvoice();
      send(res, withItems(invoice), 201);
    } catch (e) {
      err(res, e.message);
    }
  });

  // DELETE /api/invoices/:id
  app.delete('/api/invoices/:id', (req, res) => {
    const { id } = req.params;
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    if (!inv) return err(res, 'Invoice not found.', 404);

    // sql.js doesn't enforce FK cascade, so delete items manually first
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id);
    db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
    send(res, { message: 'Invoice deleted.' });
  });

  // ── Serve React frontend in production ──────────────────────────────────
  const distPath = path.join(__dirname, '..', 'dist');
  app.use(express.static(distPath));
  // SPA catch-all: any non-API route serves index.html
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });

  // ── Start listening ─────────────────────────────────────────────────────
  app.listen(PORT, () => {
    console.log(`\n✅ Invoicer Pro API  →  http://localhost:${PORT}`);
    console.log('   Login: admin / admin123\n');
  });
}

start();
