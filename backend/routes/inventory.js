/**
 * Inventory module: categories, products, stock ledger & adjustments,
 * suppliers, purchase orders (receiving a PO adds stock).
 */
const express = require('express');
const { h, bad, notFound, str, reqStr, num, oneOf, optionalEmail, optionalPhone, paging, dateRange, round2 } = require('../lib');

module.exports = function inventoryRoutes(db, { requireAuth, requireRole, audit, moveStock, nextNumber, getSetting }) {
  const r = express.Router();
  const anyUser = [requireAuth];
  const stockStaff = [requireAuth, requireRole('admin', 'inventory')];

  // ── Categories ────────────────────────────────────────────────────────────
  r.get('/categories', anyUser, (req, res) => {
    res.json(db.prepare(`
      SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
      FROM categories c ORDER BY c.name COLLATE NOCASE`).all());
  });

  r.post('/categories', stockStaff, h((req, res) => {
    const name = reqStr(req.body.name, 'Category name', 60);
    if (db.prepare('SELECT 1 FROM categories WHERE name = ?').get(name)) throw bad('That category already exists.');
    const { lastInsertRowid: id } = db.prepare('INSERT INTO categories (name) VALUES (?)').run(name);
    audit(req, 'create_category', 'category', id, { name });
    res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  }));

  r.put('/categories/:id', stockStaff, h((req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id)) throw notFound('Category');
    const name = reqStr(req.body.name, 'Category name', 60);
    if (db.prepare('SELECT 1 FROM categories WHERE name = ? AND id != ?').get(name, id)) throw bad('That category already exists.');
    db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, id);
    audit(req, 'update_category', 'category', id, { name });
    res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  }));

  r.delete('/categories/:id', stockStaff, h((req, res) => {
    const id = Number(req.params.id);
    const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    if (!c) throw notFound('Category');
    db.transaction(() => {
      db.prepare('UPDATE products SET category_id = NULL WHERE category_id = ?').run(id);
      db.prepare('DELETE FROM categories WHERE id = ?').run(id);
      audit(req, 'delete_category', 'category', id, { name: c.name });
    })();
    res.json({ ok: true });
  }));

  // ── Products ──────────────────────────────────────────────────────────────
  const PRODUCT_SELECT = `
    SELECT p.*, c.name AS category_name,
           CASE WHEN p.stock <= 0 THEN 'out' WHEN p.stock <= p.reorder_level THEN 'low' ELSE 'ok' END AS stock_status
    FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

  r.get('/products', anyUser, (req, res) => {
    const where = [];
    const args = [];
    if (req.query.include_inactive !== '1') where.push('p.active = 1');
    if (req.query.q) {
      where.push('(p.name LIKE ? OR p.sku LIKE ?)');
      args.push(`%${req.query.q}%`, `%${req.query.q}%`);
    }
    if (req.query.category_id) { where.push('p.category_id = ?'); args.push(Number(req.query.category_id)); }
    if (req.query.stock === 'low') where.push('p.stock > 0 AND p.stock <= p.reorder_level');
    if (req.query.stock === 'out') where.push('p.stock <= 0');
    if (req.query.stock === 'attention') where.push('p.stock <= p.reorder_level');
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    let rows = db.prepare(`${PRODUCT_SELECT} ${w} ORDER BY p.name COLLATE NOCASE`).all(...args);
    // Sales staff don't need to see purchase cost.
    if (req.user.role === 'sales') rows = rows.map(({ cost_price, ...rest }) => rest);
    res.json(rows);
  });

  r.get('/products/:id', anyUser, h((req, res) => {
    const p = db.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).get(Number(req.params.id));
    if (!p) throw notFound('Product');
    if (req.user.role === 'sales') delete p.cost_price;
    res.json(p);
  }));

  function readProduct(body, existing = {}) {
    const pick = (k, fn) => (body[k] !== undefined ? fn(body[k]) : existing[k]);
    const out = {
      sku:           pick('sku', v => reqStr(v, 'SKU', 40).toUpperCase()),
      name:          pick('name', v => reqStr(v, 'Product name', 120)),
      category_id:   pick('category_id', v => (v === null || v === '' ? null : num(v, 'Category', { integer: true, min: 1 }))),
      unit:          pick('unit', v => str(v, 12) || 'pcs'),
      cost_price:    pick('cost_price', v => round2(num(v, 'Cost price', { min: 0 }))),
      price:         pick('price', v => round2(num(v, 'Selling price', { min: 0.01 }))),
      tax_rate:      pick('tax_rate', v => num(v, 'Tax rate', { min: 0, max: 100 })),
      reorder_level: pick('reorder_level', v => num(v, 'Reorder level', { min: 0, integer: true })),
      active:        pick('active', v => (v ? 1 : 0)),
    };
    if (out.category_id && !db.prepare('SELECT 1 FROM categories WHERE id = ?').get(out.category_id)) throw bad('Category does not exist.');
    return out;
  }

  function nextSku() {
    const rows = db.prepare("SELECT sku FROM products WHERE sku LIKE 'SKU-%'").all();
    const max = rows.reduce((m, r) => Math.max(m, parseInt(r.sku.slice(4), 10) || 0), 0);
    return 'SKU-' + String(max + 1).padStart(4, '0');
  }

  r.get('/products-next-sku', stockStaff, (req, res) => res.json({ sku: nextSku() }));

  r.post('/products', stockStaff, h((req, res) => {
    const body = { ...req.body };
    if (!str(body.sku)) body.sku = nextSku();
    if (body.tax_rate === undefined || body.tax_rate === '') body.tax_rate = getSetting('default_tax_rate') || 0;
    const p = readProduct(body, { unit: 'pcs', cost_price: 0, reorder_level: 5, active: 1, category_id: null });
    const opening = num(req.body.opening_stock ?? 0, 'Opening stock', { min: 0, integer: true });
    if (db.prepare('SELECT 1 FROM products WHERE sku = ?').get(p.sku)) throw bad(`SKU ${p.sku} is already in use.`);

    const id = db.transaction(() => {
      const { lastInsertRowid } = db.prepare(`
        INSERT INTO products (sku, name, category_id, unit, cost_price, price, tax_rate, reorder_level, active, stock)
        VALUES (?,?,?,?,?,?,?,?,?,0)`)
        .run(p.sku, p.name, p.category_id, p.unit, p.cost_price, p.price, p.tax_rate, p.reorder_level, p.active);
      if (opening > 0) moveStock({ productId: lastInsertRowid, change: opening, type: 'opening', note: 'Opening stock', userId: req.user.id });
      audit(req, 'create_product', 'product', lastInsertRowid, { sku: p.sku, name: p.name, opening });
      return lastInsertRowid;
    })();
    res.status(201).json(db.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).get(id));
  }));

  r.put('/products/:id', stockStaff, h((req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) throw notFound('Product');
    if (req.body.stock !== undefined) throw bad('Use a stock adjustment to change quantity on hand.');
    const p = readProduct(req.body, existing);
    if (db.prepare('SELECT 1 FROM products WHERE sku = ? AND id != ?').get(p.sku, id)) throw bad(`SKU ${p.sku} is already in use.`);
    db.prepare(`UPDATE products SET sku=?, name=?, category_id=?, unit=?, cost_price=?, price=?, tax_rate=?, reorder_level=?, active=?,
                updated_at=datetime('now') WHERE id=?`)
      .run(p.sku, p.name, p.category_id, p.unit, p.cost_price, p.price, p.tax_rate, p.reorder_level, p.active, id);
    const changed = Object.keys(p).filter(k => p[k] !== existing[k]);
    audit(req, 'update_product', 'product', id, { sku: p.sku, changed });
    res.json(db.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).get(id));
  }));

  // Delete if never used; otherwise archive (keeps invoice / PO history intact).
  r.delete('/products/:id', stockStaff, h((req, res) => {
    const id = Number(req.params.id);
    const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!p) throw notFound('Product');
    const used = db.prepare('SELECT 1 FROM invoice_items WHERE product_id = ? UNION SELECT 1 FROM purchase_order_items WHERE product_id = ? LIMIT 1').get(id, id);
    if (used) {
      db.prepare("UPDATE products SET active = 0, updated_at = datetime('now') WHERE id = ?").run(id);
      audit(req, 'archive_product', 'product', id, { sku: p.sku, name: p.name });
      return res.json({ archived: true, message: `"${p.name}" has sales or purchase history, so it was archived instead of deleted.` });
    }
    db.transaction(() => {
      db.prepare('DELETE FROM stock_movements WHERE product_id = ?').run(id);
      db.prepare('DELETE FROM products WHERE id = ?').run(id);
      audit(req, 'delete_product', 'product', id, { sku: p.sku, name: p.name });
    })();
    res.json({ deleted: true, message: `"${p.name}" deleted.` });
  }));

  // ── Stock ledger ──────────────────────────────────────────────────────────
  r.get('/stock/movements', stockStaff, (req, res) => {
    const { limit, offset } = paging(req.query, 100);
    const { from, to } = dateRange(req.query);
    const where = [];
    const args = [];
    if (req.query.product_id) { where.push('m.product_id = ?'); args.push(Number(req.query.product_id)); }
    if (req.query.type)       { where.push('m.type = ?');       args.push(String(req.query.type)); }
    if (from) { where.push('m.created_at >= ?'); args.push(from); }
    if (to)   { where.push('m.created_at <= ?'); args.push(to); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) AS c FROM stock_movements m ${w}`).get(...args).c;
    const rows = db.prepare(`
      SELECT m.*, p.name AS product_name, p.sku, u.name AS user_name
      FROM stock_movements m
      JOIN products p ON p.id = m.product_id
      LEFT JOIN users u ON u.id = m.user_id
      ${w} ORDER BY m.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    res.json({ total, rows });
  });

  r.post('/stock/adjust', stockStaff, h((req, res) => {
    const productId = num(req.body.product_id, 'Product', { integer: true, min: 1 });
    const change = num(req.body.change, 'Quantity change', { integer: true });
    if (change === 0) throw bad('Quantity change cannot be zero.');
    const reason = oneOf(req.body.reason, 'Reason', ['count', 'damaged', 'lost', 'returned', 'other']);
    const note = str(req.body.note, 200);
    const label = { count: 'Stock count correction', damaged: 'Damaged', lost: 'Lost / stolen', returned: 'Customer return', other: 'Other' }[reason];
    const balance = db.transaction(() => {
      const b = moveStock({ productId, change, type: 'adjustment', reference: label, note, userId: req.user.id });
      audit(req, 'adjust_stock', 'product', productId, { change, reason, note });
      return b;
    })();
    res.json({ product_id: productId, stock: balance });
  }));

  // ── Suppliers ─────────────────────────────────────────────────────────────
  r.get('/suppliers', stockStaff, (req, res) => {
    const q = req.query.q ? `%${req.query.q}%` : null;
    res.json(db.prepare(`
      SELECT s.*,
        (SELECT COUNT(*) FROM purchase_orders po WHERE po.supplier_id = s.id) AS po_count,
        (SELECT COALESCE(SUM(total),0) FROM purchase_orders po WHERE po.supplier_id = s.id AND po.status = 'received') AS total_purchased
      FROM suppliers s
      ${q ? 'WHERE s.name LIKE ? OR s.contact_person LIKE ? OR s.phone LIKE ?' : ''}
      ORDER BY s.name COLLATE NOCASE`).all(...(q ? [q, q, q] : [])));
  });

  function readSupplier(b) {
    const gstin = str(b.gstin, 15).toUpperCase();
    if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) throw bad('GSTIN must be 15 letters/digits.');
    return {
      name: reqStr(b.name, 'Supplier name', 120),
      contact_person: str(b.contact_person, 100),
      phone: optionalPhone(b.phone),
      email: optionalEmail(b.email),
      gstin,
      address: str(b.address, 300),
    };
  }

  r.post('/suppliers', stockStaff, h((req, res) => {
    const s = readSupplier(req.body);
    const { lastInsertRowid: id } = db.prepare(
      'INSERT INTO suppliers (name, contact_person, phone, email, gstin, address) VALUES (?,?,?,?,?,?)'
    ).run(s.name, s.contact_person, s.phone, s.email, s.gstin, s.address);
    audit(req, 'create_supplier', 'supplier', id, { name: s.name });
    res.status(201).json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
  }));

  r.put('/suppliers/:id', stockStaff, h((req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM suppliers WHERE id = ?').get(id)) throw notFound('Supplier');
    const s = readSupplier(req.body);
    db.prepare('UPDATE suppliers SET name=?, contact_person=?, phone=?, email=?, gstin=?, address=? WHERE id=?')
      .run(s.name, s.contact_person, s.phone, s.email, s.gstin, s.address, id);
    audit(req, 'update_supplier', 'supplier', id, { name: s.name });
    res.json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id));
  }));

  r.delete('/suppliers/:id', stockStaff, h((req, res) => {
    const id = Number(req.params.id);
    const s = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
    if (!s) throw notFound('Supplier');
    if (db.prepare('SELECT 1 FROM purchase_orders WHERE supplier_id = ?').get(id)) {
      throw bad('This supplier has purchase orders and cannot be deleted.');
    }
    db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
    audit(req, 'delete_supplier', 'supplier', id, { name: s.name });
    res.json({ ok: true });
  }));

  // ── Purchase orders ───────────────────────────────────────────────────────
  const PO_SELECT = `
    SELECT po.*, s.name AS supplier_name, u.name AS created_by_name, ru.name AS received_by_name,
      (SELECT COUNT(*) FROM purchase_order_items i WHERE i.po_id = po.id) AS item_count
    FROM purchase_orders po
    JOIN suppliers s ON s.id = po.supplier_id
    LEFT JOIN users u ON u.id = po.created_by
    LEFT JOIN users ru ON ru.id = po.received_by`;

  function poWithItems(id) {
    const po = db.prepare(`${PO_SELECT} WHERE po.id = ?`).get(id);
    if (!po) throw notFound('Purchase order');
    po.items = db.prepare(`
      SELECT i.*, p.name AS product_name, p.sku, p.unit
      FROM purchase_order_items i JOIN products p ON p.id = i.product_id
      WHERE i.po_id = ? ORDER BY i.id`).all(id);
    return po;
  }

  r.get('/purchase-orders', stockStaff, (req, res) => {
    const where = [];
    const args = [];
    if (req.query.status) { where.push('po.status = ?'); args.push(String(req.query.status)); }
    if (req.query.supplier_id) { where.push('po.supplier_id = ?'); args.push(Number(req.query.supplier_id)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    res.json(db.prepare(`${PO_SELECT} ${w} ORDER BY po.id DESC`).all(...args));
  });

  r.get('/purchase-orders/:id', stockStaff, h((req, res) => res.json(poWithItems(Number(req.params.id)))));

  r.post('/purchase-orders', stockStaff, h((req, res) => {
    const supplierId = num(req.body.supplier_id, 'Supplier', { integer: true, min: 1 });
    if (!db.prepare('SELECT 1 FROM suppliers WHERE id = ?').get(supplierId)) throw bad('Supplier does not exist.');
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length) throw bad('Add at least one product to the purchase order.');
    const lines = items.map((it, i) => {
      const productId = num(it.product_id, `Product on line ${i + 1}`, { integer: true, min: 1 });
      if (!db.prepare('SELECT 1 FROM products WHERE id = ?').get(productId)) throw bad(`Product on line ${i + 1} does not exist.`);
      return {
        productId,
        qty: num(it.qty, `Quantity on line ${i + 1}`, { integer: true, min: 1 }),
        cost: round2(num(it.cost_price, `Cost price on line ${i + 1}`, { min: 0 })),
      };
    });
    const total = round2(lines.reduce((s, l) => s + l.qty * l.cost, 0));
    const notes = str(req.body.notes, 500);

    const id = db.transaction(() => {
      const number = nextNumber('po_prefix', 'po_next_no');
      const { lastInsertRowid } = db.prepare(
        'INSERT INTO purchase_orders (number, supplier_id, total, notes, created_by) VALUES (?,?,?,?,?)'
      ).run(number, supplierId, total, notes, req.user.id);
      for (const l of lines) {
        db.prepare('INSERT INTO purchase_order_items (po_id, product_id, qty, cost_price) VALUES (?,?,?,?)')
          .run(lastInsertRowid, l.productId, l.qty, l.cost);
      }
      audit(req, 'create_po', 'purchase_order', lastInsertRowid, { number, total });
      return lastInsertRowid;
    })();
    res.status(201).json(poWithItems(id));
  }));

  r.post('/purchase-orders/:id/receive', stockStaff, h((req, res) => {
    const id = Number(req.params.id);
    const po = poWithItems(id);
    if (po.status !== 'ordered') throw bad(`This purchase order is already ${po.status}.`);
    const updateCost = req.body.update_cost_price !== false;
    db.transaction(() => {
      for (const it of po.items) {
        moveStock({ productId: it.product_id, change: it.qty, type: 'purchase', reference: po.number,
                    note: `Received from ${po.supplier_name}`, userId: req.user.id });
        if (updateCost) db.prepare('UPDATE products SET cost_price = ? WHERE id = ?').run(it.cost_price, it.product_id);
      }
      db.prepare("UPDATE purchase_orders SET status='received', received_at=datetime('now'), received_by=? WHERE id=?")
        .run(req.user.id, id);
      audit(req, 'receive_po', 'purchase_order', id, { number: po.number });
    })();
    res.json(poWithItems(id));
  }));

  r.post('/purchase-orders/:id/cancel', stockStaff, h((req, res) => {
    const id = Number(req.params.id);
    const po = poWithItems(id);
    if (po.status !== 'ordered') throw bad(`This purchase order is already ${po.status}.`);
    db.prepare("UPDATE purchase_orders SET status='cancelled' WHERE id=?").run(id);
    audit(req, 'cancel_po', 'purchase_order', id, { number: po.number });
    res.json(poWithItems(id));
  }));

  return r;
};
