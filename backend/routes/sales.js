/**
 * Sales module: customers, invoices (server-priced, GST + discount),
 * payments, and voiding (admin only; restocks items).
 */
const express = require('express');
const { h, bad, notFound, str, reqStr, num, oneOf, optionalEmail, optionalPhone, paging, dateRange, round2 } = require('../lib');

const METHODS = ['cash', 'upi', 'card', 'bank', 'other'];

/**
 * Invoice maths (mirrored in src/lib/invoiceMath.js):
 *   line_total = qty × price                       (pre-discount, pre-tax)
 *   subtotal   = Σ line_total
 *   discount is spread across lines pro-rata; tax is charged on the discounted value
 *   tax_amount = round2(line_total × (1 − discount/subtotal) × tax_rate/100)
 *   total      = subtotal − discount + Σ tax_amount
 */
function computeInvoice(lines, discount) {
  const subtotal = round2(lines.reduce((s, l) => s + l.line_total, 0));
  const ratio = subtotal > 0 ? (subtotal - discount) / subtotal : 0;
  for (const l of lines) l.tax_amount = round2(l.line_total * ratio * l.tax_rate / 100);
  const tax_total = round2(lines.reduce((s, l) => s + l.tax_amount, 0));
  const total = round2(subtotal - discount + tax_total);
  return { subtotal, tax_total, total };
}

const statusFor = (total, paid) => (paid >= total - 0.005 ? 'paid' : paid > 0 ? 'partial' : 'unpaid');

module.exports = function salesRoutes(db, { requireAuth, requireRole, audit, moveStock, nextNumber, getSetting }) {
  const r = express.Router();
  const salesStaff = [requireAuth, requireRole('admin', 'sales')];
  const adminOnly  = [requireAuth, requireRole('admin')];

  // ── Customers ─────────────────────────────────────────────────────────────
  const CUSTOMER_SELECT = `
    SELECT c.*,
      (SELECT COUNT(*) FROM invoices i WHERE i.customer_id = c.id) AS invoice_count,
      (SELECT COALESCE(SUM(total),0) FROM invoices i WHERE i.customer_id = c.id AND i.status != 'void') AS total_billed,
      (SELECT COALESCE(SUM(total - amount_paid),0) FROM invoices i WHERE i.customer_id = c.id AND i.status IN ('unpaid','partial')) AS outstanding
    FROM customers c`;

  r.get('/customers', salesStaff, (req, res) => {
    const q = req.query.q ? `%${req.query.q}%` : null;
    res.json(db.prepare(`${CUSTOMER_SELECT}
      ${q ? 'WHERE c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?' : ''}
      ORDER BY c.name COLLATE NOCASE`).all(...(q ? [q, q, q] : [])));
  });

  r.get('/customers/:id', salesStaff, h((req, res) => {
    const c = db.prepare(`${CUSTOMER_SELECT} WHERE c.id = ?`).get(Number(req.params.id));
    if (!c) throw notFound('Customer');
    c.invoices = db.prepare('SELECT id, number, status, total, amount_paid, created_at FROM invoices WHERE customer_id = ? ORDER BY id DESC').all(c.id);
    res.json(c);
  }));

  function readCustomer(b) {
    const gstin = str(b.gstin, 15).toUpperCase();
    if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) throw bad('GSTIN must be 15 letters/digits.');
    return {
      name: reqStr(b.name, 'Customer name', 120),
      phone: optionalPhone(b.phone),
      email: optionalEmail(b.email),
      gstin,
      address: str(b.address, 300),
    };
  }

  r.post('/customers', salesStaff, h((req, res) => {
    const c = readCustomer(req.body);
    if (c.phone && db.prepare('SELECT 1 FROM customers WHERE phone = ?').get(c.phone)) {
      throw bad('A customer with this phone number already exists.');
    }
    const { lastInsertRowid: id } = db.prepare('INSERT INTO customers (name, phone, email, gstin, address) VALUES (?,?,?,?,?)')
      .run(c.name, c.phone, c.email, c.gstin, c.address);
    audit(req, 'create_customer', 'customer', id, { name: c.name });
    res.status(201).json(db.prepare(`${CUSTOMER_SELECT} WHERE c.id = ?`).get(id));
  }));

  r.put('/customers/:id', salesStaff, h((req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM customers WHERE id = ?').get(id)) throw notFound('Customer');
    const c = readCustomer(req.body);
    if (c.phone && db.prepare('SELECT 1 FROM customers WHERE phone = ? AND id != ?').get(c.phone, id)) {
      throw bad('A customer with this phone number already exists.');
    }
    db.prepare('UPDATE customers SET name=?, phone=?, email=?, gstin=?, address=? WHERE id=?')
      .run(c.name, c.phone, c.email, c.gstin, c.address, id);
    audit(req, 'update_customer', 'customer', id, { name: c.name });
    res.json(db.prepare(`${CUSTOMER_SELECT} WHERE c.id = ?`).get(id));
  }));

  r.delete('/customers/:id', adminOnly, h((req, res) => {
    const id = Number(req.params.id);
    const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!c) throw notFound('Customer');
    if (db.prepare('SELECT 1 FROM invoices WHERE customer_id = ?').get(id)) {
      throw bad('This customer has invoices and cannot be deleted.');
    }
    db.prepare('DELETE FROM customers WHERE id = ?').run(id);
    audit(req, 'delete_customer', 'customer', id, { name: c.name });
    res.json({ ok: true });
  }));

  // ── Invoices ──────────────────────────────────────────────────────────────
  const INVOICE_SELECT = `
    SELECT i.*, u.name AS created_by_name, vu.name AS voided_by_name,
      c.phone AS customer_phone, c.email AS customer_email, c.gstin AS customer_gstin, c.address AS customer_address,
      (SELECT COUNT(*) FROM invoice_items it WHERE it.invoice_id = i.id) AS item_count
    FROM invoices i
    LEFT JOIN users u ON u.id = i.created_by
    LEFT JOIN users vu ON vu.id = i.voided_by
    LEFT JOIN customers c ON c.id = i.customer_id`;

  function invoiceFull(id) {
    const inv = db.prepare(`${INVOICE_SELECT} WHERE i.id = ?`).get(id);
    if (!inv) throw notFound('Invoice');
    inv.items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id').all(id);
    inv.payments = db.prepare(`
      SELECT p.*, u.name AS received_by_name FROM payments p LEFT JOIN users u ON u.id = p.received_by
      WHERE p.invoice_id = ? ORDER BY p.id`).all(id);
    inv.balance = round2(inv.status === 'void' ? 0 : inv.total - inv.amount_paid);
    return inv;
  }

  r.get('/invoices', salesStaff, (req, res) => {
    const { limit, offset } = paging(req.query, 50);
    const { from, to } = dateRange(req.query);
    const where = [];
    const args = [];
    if (req.query.q) {
      where.push('(i.number LIKE ? OR i.customer_name LIKE ?)');
      args.push(`%${req.query.q}%`, `%${req.query.q}%`);
    }
    if (req.query.status === 'outstanding') where.push("i.status IN ('unpaid','partial')");
    else if (req.query.status) { where.push('i.status = ?'); args.push(String(req.query.status)); }
    if (req.query.customer_id) { where.push('i.customer_id = ?'); args.push(Number(req.query.customer_id)); }
    if (req.query.mine === '1') { where.push('i.created_by = ?'); args.push(req.user.id); }
    if (from) { where.push('i.created_at >= ?'); args.push(from); }
    if (to)   { where.push('i.created_at <= ?'); args.push(to); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const agg = db.prepare(`SELECT COUNT(*) AS c,
        COALESCE(SUM(CASE WHEN i.status != 'void' THEN i.total END),0) AS total,
        COALESCE(SUM(CASE WHEN i.status IN ('unpaid','partial') THEN i.total - i.amount_paid END),0) AS outstanding
      FROM invoices i ${w}`).get(...args);
    const rows = db.prepare(`${INVOICE_SELECT} ${w} ORDER BY i.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    res.json({ total: agg.c, sum_total: round2(agg.total), sum_outstanding: round2(agg.outstanding), rows });
  });

  r.get('/invoices/:id', salesStaff, h((req, res) => res.json(invoiceFull(Number(req.params.id)))));

  r.post('/invoices', salesStaff, h((req, res) => {
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    if (!rawItems.length) throw bad('Add at least one item to the invoice.');

    // Merge duplicate products and price everything from the database.
    const qtyById = new Map();
    rawItems.forEach((it, i) => {
      const pid = num(it.product_id, `Product on line ${i + 1}`, { integer: true, min: 1 });
      const qty = num(it.qty, `Quantity on line ${i + 1}`, { integer: true, min: 1, max: 100000 });
      qtyById.set(pid, (qtyById.get(pid) || 0) + qty);
    });
    const lines = [...qtyById].map(([pid, qty]) => {
      const p = db.prepare('SELECT * FROM products WHERE id = ?').get(pid);
      if (!p || !p.active) throw bad('One of the selected products is no longer available.');
      return { product_id: p.id, name: p.name, sku: p.sku, qty, price: p.price, tax_rate: p.tax_rate, line_total: round2(qty * p.price) };
    });

    const subtotalPreview = round2(lines.reduce((s, l) => s + l.line_total, 0));
    const discount = round2(num(req.body.discount ?? 0, 'Discount', { min: 0 }));
    if (discount > subtotalPreview) throw bad('Discount cannot exceed the subtotal.');
    if (req.user.role !== 'admin') {
      const maxPct = Number(getSetting('max_discount_pct')) || 0;
      if (discount > round2(subtotalPreview * maxPct / 100) + 0.005) {
        throw bad(`Sales staff can give at most ${maxPct}% discount. Ask an administrator for more.`);
      }
    }
    const { subtotal, tax_total, total } = computeInvoice(lines, discount);

    // Customer
    let customerId = null;
    let customerName = str(req.body.customer_name, 120) || 'Walk-in Customer';
    if (req.body.customer_id) {
      const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(req.body.customer_id));
      if (!c) throw bad('Customer does not exist.');
      customerId = c.id;
      customerName = c.name;
    }

    // Optional payment taken at the counter
    let payment = null;
    if (req.body.payment && Number(req.body.payment.amount) > 0) {
      payment = {
        amount: round2(num(req.body.payment.amount, 'Payment amount', { min: 0.01 })),
        method: oneOf(req.body.payment.method, 'Payment method', METHODS),
        reference: str(req.body.payment.reference, 80),
      };
      if (payment.amount > total + 0.005) throw bad('Payment cannot exceed the invoice total.');
    }
    const paid = payment ? payment.amount : 0;
    const notes = str(req.body.notes, 500);

    const id = db.transaction(() => {
      const number = nextNumber('invoice_prefix', 'invoice_next_no');
      const { lastInsertRowid: invId } = db.prepare(`
        INSERT INTO invoices (number, customer_id, customer_name, status, subtotal, discount, tax_total, total, amount_paid, notes, created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .run(number, customerId, customerName, statusFor(total, paid), subtotal, discount, tax_total, total, paid, notes, req.user.id);
      for (const l of lines) {
        moveStock({ productId: l.product_id, change: -l.qty, type: 'sale', reference: number, userId: req.user.id });
        db.prepare(`INSERT INTO invoice_items (invoice_id, product_id, name, sku, qty, price, tax_rate, tax_amount, line_total)
                    VALUES (?,?,?,?,?,?,?,?,?)`)
          .run(invId, l.product_id, l.name, l.sku, l.qty, l.price, l.tax_rate, l.tax_amount, l.line_total);
      }
      if (payment) {
        db.prepare('INSERT INTO payments (invoice_id, amount, method, reference, received_by) VALUES (?,?,?,?,?)')
          .run(invId, payment.amount, payment.method, payment.reference, req.user.id);
      }
      audit(req, 'create_invoice', 'invoice', invId, { number, total, customer: customerName });
      return invId;
    })();
    res.status(201).json(invoiceFull(id));
  }));

  r.post('/invoices/:id/payments', salesStaff, h((req, res) => {
    const id = Number(req.params.id);
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    if (!inv) throw notFound('Invoice');
    if (inv.status === 'void') throw bad('Cannot record a payment on a void invoice.');
    const balance = round2(inv.total - inv.amount_paid);
    if (balance <= 0) throw bad('This invoice is already fully paid.');
    const amount = round2(num(req.body.amount, 'Payment amount', { min: 0.01 }));
    if (amount > balance + 0.005) throw bad(`Payment cannot exceed the balance due (${balance.toFixed(2)}).`);
    const method = oneOf(req.body.method, 'Payment method', METHODS);
    const reference = str(req.body.reference, 80);

    db.transaction(() => {
      db.prepare('INSERT INTO payments (invoice_id, amount, method, reference, received_by) VALUES (?,?,?,?,?)')
        .run(id, amount, method, reference, req.user.id);
      const paid = round2(inv.amount_paid + amount);
      db.prepare('UPDATE invoices SET amount_paid = ?, status = ? WHERE id = ?').run(paid, statusFor(inv.total, paid), id);
      audit(req, 'record_payment', 'invoice', id, { number: inv.number, amount, method });
    })();
    res.status(201).json(invoiceFull(id));
  }));

  r.post('/invoices/:id/void', adminOnly, h((req, res) => {
    const id = Number(req.params.id);
    const inv = invoiceFull(id);
    if (inv.status === 'void') throw bad('This invoice is already void.');
    const reason = reqStr(req.body.reason, 'Reason', 200);
    db.transaction(() => {
      for (const it of inv.items) {
        if (it.product_id && db.prepare('SELECT 1 FROM products WHERE id = ?').get(it.product_id)) {
          moveStock({ productId: it.product_id, change: it.qty, type: 'void', reference: inv.number, note: reason, userId: req.user.id });
        }
      }
      db.prepare("UPDATE invoices SET status='void', voided_at=datetime('now'), voided_by=?, void_reason=? WHERE id=?")
        .run(req.user.id, reason, id);
      audit(req, 'void_invoice', 'invoice', id, { number: inv.number, total: inv.total, reason });
    })();
    res.json(invoiceFull(id));
  }));

  return r;
};

module.exports.computeInvoice = computeInvoice;
