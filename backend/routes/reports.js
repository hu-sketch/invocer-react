/**
 * Reports & dashboard. Sales staff only ever see their own sales figures.
 */
const express = require('express');
const { h, dateRange, round2, toSqlUtc } = require('../lib');

/** Local YYYY-MM-DD for a Date. */
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

module.exports = function reportRoutes(db, { requireAuth, requireRole }) {
  const r = express.Router();

  // SQLite's 'localtime' follows the server timezone, matching dateRange().
  const LOCAL_DAY = "date(created_at, 'localtime')";

  /** Build the WHERE clause for non-void invoices in range, optionally for one user. */
  function invoiceScope({ from, to, userId }, alias = '') {
    const a = alias ? `${alias}.` : '';
    const where = [`${a}status != 'void'`];
    const args = [];
    if (from)   { where.push(`${a}created_at >= ?`); args.push(from); }
    if (to)     { where.push(`${a}created_at <= ?`); args.push(to); }
    if (userId) { where.push(`${a}created_by = ?`);  args.push(userId); }
    return { w: `WHERE ${where.join(' AND ')}`, args };
  }

  function salesSummary(scope) {
    const { w, args } = invoiceScope(scope);
    const s = db.prepare(`
      SELECT COUNT(*) AS invoices, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(discount),0) AS discount,
             COALESCE(SUM(tax_total),0) AS tax, COALESCE(SUM(total - amount_paid),0) AS outstanding,
             COALESCE(SUM(amount_paid),0) AS collected
      FROM invoices ${w}`).get(...args);
    for (const k of Object.keys(s)) if (k !== 'invoices') s[k] = round2(s[k]);
    s.average = s.invoices ? round2(s.revenue / s.invoices) : 0;
    return s;
  }

  /** Revenue per local day, with zero-filled gaps between fromDay and toDay. */
  function dailySeries(scope, fromDay, toDay) {
    const { w, args } = invoiceScope(scope);
    const rows = db.prepare(`SELECT ${LOCAL_DAY} AS day, COUNT(*) AS invoices, SUM(total) AS revenue
                             FROM invoices ${w} GROUP BY day ORDER BY day`).all(...args);
    const byDay = Object.fromEntries(rows.map(r => [r.day, r]));
    const out = [];
    const d = new Date(`${fromDay}T00:00:00`);
    const end = new Date(`${toDay}T00:00:00`);
    for (let i = 0; d <= end && i < 400; i++, d.setDate(d.getDate() + 1)) {
      const k = ymd(d);
      out.push({ date: k, invoices: byDay[k]?.invoices || 0, revenue: round2(byDay[k]?.revenue || 0) });
    }
    return out;
  }

  function topProducts(scope, limit = 10) {
    const { w, args } = invoiceScope(scope, 'i');
    return db.prepare(`
      SELECT it.name, it.sku, SUM(it.qty) AS qty, ROUND(SUM(it.line_total), 2) AS revenue
      FROM invoice_items it JOIN invoices i ON i.id = it.invoice_id
      ${w} GROUP BY COALESCE(it.product_id, it.name) ORDER BY qty DESC, revenue DESC LIMIT ?`).all(...args, limit);
  }

  // ── Sales report ──────────────────────────────────────────────────────────
  r.get('/reports/sales', requireAuth, requireRole('admin', 'sales'), h((req, res) => {
    const today = ymd(new Date());
    const fromDay = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from
      : ymd(new Date(Date.now() - 29 * 86400000));
    const toDay = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : today;
    const { from, to } = dateRange({ from: fromDay, to: toDay });
    const isAdmin = req.user.role === 'admin';
    const userId = isAdmin ? (Number(req.query.user_id) || null) : req.user.id;
    const scope = { from, to, userId };

    const pScope = invoiceScope(scope, 'i');
    const byMethod = db.prepare(`
      SELECT p.method, ROUND(SUM(p.amount), 2) AS amount, COUNT(*) AS count
      FROM payments p JOIN invoices i ON i.id = p.invoice_id
      ${pScope.w} GROUP BY p.method ORDER BY amount DESC`).all(...pScope.args);

    const byUser = isAdmin ? db.prepare(`
      SELECT u.id AS user_id, u.name, u.username, COUNT(i.id) AS invoices, ROUND(SUM(i.total), 2) AS revenue
      FROM invoices i JOIN users u ON u.id = i.created_by
      ${invoiceScope(scope, 'i').w} GROUP BY u.id ORDER BY revenue DESC`).all(...invoiceScope(scope, 'i').args) : [];

    const { w, args } = invoiceScope(scope, 'i');
    const invoices = db.prepare(`
      SELECT i.id, i.number, i.customer_name, i.status, i.subtotal, i.discount, i.tax_total, i.total, i.amount_paid,
             i.created_at, u.name AS created_by_name
      FROM invoices i LEFT JOIN users u ON u.id = i.created_by ${w} ORDER BY i.id DESC`).all(...args);

    res.json({
      from: fromDay, to: toDay, user_id: userId,
      summary: salesSummary(scope),
      daily: dailySeries(scope, fromDay, toDay),
      top_products: topProducts(scope),
      by_method: byMethod,
      by_user: byUser,
      invoices,
    });
  }));

  // ── Inventory report ──────────────────────────────────────────────────────
  function inventorySummary() {
    const s = db.prepare(`
      SELECT COUNT(*) AS products, COALESCE(SUM(stock),0) AS units,
             COALESCE(SUM(stock * cost_price),0) AS value_cost, COALESCE(SUM(stock * price),0) AS value_retail,
             SUM(CASE WHEN stock <= 0 THEN 1 ELSE 0 END) AS out_of_stock,
             SUM(CASE WHEN stock > 0 AND stock <= reorder_level THEN 1 ELSE 0 END) AS low_stock
      FROM products WHERE active = 1`).get();
    s.value_cost = round2(s.value_cost);
    s.value_retail = round2(s.value_retail);
    s.out_of_stock = s.out_of_stock || 0;
    s.low_stock = s.low_stock || 0;
    return s;
  }

  const lowStockList = (limit) => db.prepare(`
    SELECT id, sku, name, stock, reorder_level, unit FROM products
    WHERE active = 1 AND stock <= reorder_level ORDER BY stock ASC, name LIMIT ?`).all(limit);

  r.get('/reports/inventory', requireAuth, requireRole('admin', 'inventory'), (req, res) => {
    const byCategory = db.prepare(`
      SELECT COALESCE(c.name, 'Uncategorised') AS category, COUNT(p.id) AS products, SUM(p.stock) AS units,
             ROUND(SUM(p.stock * p.cost_price), 2) AS value_cost, ROUND(SUM(p.stock * p.price), 2) AS value_retail
      FROM products p LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.active = 1 GROUP BY c.id ORDER BY value_retail DESC`).all();
    // Net units sold in the last 30 days (voided sales returned), for "days of cover" estimates.
    const since = toSqlUtc(new Date(Date.now() - 30 * 86400000));
    const velocity = db.prepare(`
      SELECT p.id, p.sku, p.name, p.stock, p.reorder_level,
             MAX(COALESCE((SELECT -SUM(change) FROM stock_movements m WHERE m.product_id = p.id AND m.type IN ('sale','void') AND m.created_at >= ?), 0), 0) AS sold_30d
      FROM products p WHERE p.active = 1 ORDER BY sold_30d DESC, p.name LIMIT 15`).all(since);
    res.json({ summary: inventorySummary(), by_category: byCategory, low_stock: lowStockList(100), fast_movers: velocity });
  });

  // ── Dashboard (role-aware) ────────────────────────────────────────────────
  r.get('/dashboard', requireAuth, h((req, res) => {
    const role = req.user.role;
    const out = { role };
    const now = new Date();
    const today = ymd(now);

    if (role === 'admin' || role === 'sales') {
      const userId = role === 'sales' ? req.user.id : null;
      const monthStart = `${today.slice(0, 8)}01`;
      const fourteenAgo = ymd(new Date(now.getTime() - 13 * 86400000));
      out.sales = {
        today: salesSummary({ ...dateRange({ from: today, to: today }), userId }),
        month: salesSummary({ ...dateRange({ from: monthStart, to: today }), userId }),
        daily: dailySeries({ ...dateRange({ from: fourteenAgo, to: today }), userId }, fourteenAgo, today),
        top_products: topProducts({ ...dateRange({ from: monthStart, to: today }), userId }, 5),
        outstanding: round2(db.prepare(`SELECT COALESCE(SUM(total - amount_paid),0) AS v FROM invoices
          WHERE status IN ('unpaid','partial') ${userId ? 'AND created_by = ?' : ''}`).get(...(userId ? [userId] : [])).v),
        recent: db.prepare(`SELECT id, number, customer_name, status, total, created_at FROM invoices
          ${userId ? 'WHERE created_by = ?' : ''} ORDER BY id DESC LIMIT 6`).all(...(userId ? [userId] : [])),
      };
    }

    if (role === 'admin' || role === 'inventory') {
      out.inventory = {
        summary: inventorySummary(),
        low_stock: lowStockList(8),
        open_pos: db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS v FROM purchase_orders WHERE status = 'ordered'").get(),
        recent_movements: db.prepare(`
          SELECT m.id, m.change, m.type, m.reference, m.created_at, p.name AS product_name, p.sku
          FROM stock_movements m JOIN products p ON p.id = m.product_id ORDER BY m.id DESC LIMIT 6`).all(),
      };
    }

    if (role === 'admin') {
      out.admin = {
        users: db.prepare('SELECT role, COUNT(*) AS c FROM users WHERE active = 1 GROUP BY role').all(),
        recent_activity: db.prepare('SELECT id, username, action, entity, entity_id, created_at FROM audit_log ORDER BY id DESC LIMIT 8').all(),
      };
    }
    res.json(out);
  }));

  return r;
};
