/**
 * seed.js – populate an EMPTY database with realistic demo data:
 * staff accounts, categories, products, suppliers, customers, purchase
 * orders and ~30 days of invoices.
 *
 *   npm run seed            (refuses if products already exist)
 *
 * Stop the server first: the running server holds the DB in memory and
 * would overwrite the seeded file on its next save.
 */
const { initDB } = require('./db');
const { makeHelpers, round2, toSqlUtc } = require('./lib');
const { hashPassword } = require('./security');
const { computeInvoice } = require('./routes/sales');

// Deterministic pseudo-random so every seed looks the same.
let s = 42;
const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => a + Math.floor(rand() * (b - a + 1));

(async () => {
  const db = await initDB();
  const { moveStock, nextNumber } = makeHelpers(db);

  if (db.prepare('SELECT COUNT(*) AS c FROM products').get().c > 0) {
    console.log('Database already has products. Seed skipped (it only runs on an empty database).');
    return;
  }

  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get();

  db.transaction(() => {
    // ── Staff ──
    const staff = [
      ['priya', 'Priya Sharma', 'sales'],
      ['arjun', 'Arjun Mehta', 'sales'],
      ['kavya', 'Kavya Iyer', 'inventory'],
    ];
    const userIds = { admin: admin.id };
    for (const [u, name, role] of staff) {
      const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(u);
      userIds[u] = existing ? existing.id : db.prepare('INSERT INTO users (username, password_hash, name, role) VALUES (?,?,?,?)')
        .run(u, hashPassword('demo1234'), name, role).lastInsertRowid;
    }

    // ── Company settings ──
    const settings = {
      company_name: 'Sharma Electronics',
      company_tagline: 'Mobiles · Laptops · Accessories',
      company_address: '14 MG Road, Bengaluru, Karnataka 560001',
      company_phone: '9845012345',
      company_email: 'billing@sharma-electronics.in',
      company_gstin: '29ABCDE1234F1Z5',
    };
    for (const [k, v] of Object.entries(settings)) db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(v, k);

    // ── Catalogue ──
    const catalogue = {
      'Mobiles':     [['iPhone 16', 79900, 71000, 18], ['Galaxy S25', 74999, 66000, 18], ['Redmi Note 14', 17999, 14500, 18], ['OnePlus Nord 5', 29999, 25500, 18]],
      'Laptops':     [['MacBook Air M4', 109900, 98000, 18], ['ThinkPad E14', 64990, 56000, 18], ['IdeaPad Slim 3', 42990, 37000, 18]],
      'Accessories': [['USB-C Cable 1m', 399, 120, 18], ['20W Charger', 1499, 750, 18], ['Wireless Mouse', 799, 380, 18], ['Laptop Sleeve 14"', 999, 420, 12], ['Tempered Glass', 299, 60, 18]],
      'Audio':       [['AirPods 4', 12900, 10800, 18], ['boAt Rockerz 450', 1499, 900, 18], ['JBL Flip 6', 9999, 7800, 18]],
    };
    const products = [];
    let skuNo = 1;
    for (const [cat, items] of Object.entries(catalogue)) {
      const catId = db.prepare('INSERT INTO categories (name) VALUES (?)').run(cat).lastInsertRowid;
      for (const [name, price, cost, tax] of items) {
        const cheap = price < 2000;
        const reorder = cheap ? 15 : 3;
        const id = db.prepare(`INSERT INTO products (sku, name, category_id, cost_price, price, tax_rate, reorder_level, stock)
                               VALUES (?,?,?,?,?,?,?,0)`)
          .run('SKU-' + String(skuNo++).padStart(4, '0'), name, catId, cost, price, tax, reorder).lastInsertRowid;
        moveStock({ productId: id, change: cheap ? between(60, 120) : between(8, 20), type: 'opening', note: 'Opening stock', userId: admin.id });
        products.push({ id, name, price, cheap });
      }
    }

    // ── Suppliers & purchase orders ──
    const supplierIds = [
      ['Bharat Mobile Distributors', 'Rakesh Gupta', '9811122233'],
      ['TechSource India Pvt Ltd', 'Neha Kapoor', '9822233344'],
      ['Accessory Hub Wholesale', 'Imran Khan', '9833344455'],
    ].map(([name, contact, phone]) =>
      db.prepare('INSERT INTO suppliers (name, contact_person, phone) VALUES (?,?,?)').run(name, contact, phone).lastInsertRowid);

    const makePO = (supplierId, lines, receive, daysAgo) => {
      const number = nextNumber('po_prefix', 'po_next_no');
      const total = round2(lines.reduce((t, l) => t + l.qty * l.cost, 0));
      const poId = db.prepare('INSERT INTO purchase_orders (number, supplier_id, total, created_by, created_at) VALUES (?,?,?,?,?)')
        .run(number, supplierId, total, userIds.kavya, toSqlUtc(new Date(Date.now() - daysAgo * 86400000))).lastInsertRowid;
      for (const l of lines) db.prepare('INSERT INTO purchase_order_items (po_id, product_id, qty, cost_price) VALUES (?,?,?,?)').run(poId, l.id, l.qty, l.cost);
      if (receive) {
        for (const l of lines) moveStock({ productId: l.id, change: l.qty, type: 'purchase', reference: number, note: 'Received', userId: userIds.kavya });
        db.prepare("UPDATE purchase_orders SET status='received', received_at=?, received_by=? WHERE id=?")
          .run(toSqlUtc(new Date(Date.now() - (daysAgo - 2) * 86400000)), userIds.kavya, poId);
      }
    };
    const cost = (name) => db.prepare('SELECT id, cost_price AS cost FROM products WHERE name = ?').get(name);
    makePO(supplierIds[2], [{ ...cost('USB-C Cable 1m'), qty: 100 }, { ...cost('Tempered Glass'), qty: 150 }], true, 20);
    makePO(supplierIds[0], [{ ...cost('Redmi Note 14'), qty: 10 }, { ...cost('Galaxy S25'), qty: 5 }], true, 12);
    makePO(supplierIds[1], [{ ...cost('ThinkPad E14'), qty: 4 }, { ...cost('MacBook Air M4'), qty: 3 }], false, 1);

    // ── Customers ──
    const customerIds = [
      ['Asha Traders', '9876543210', '29AAACA1234B1Z2'], ['Rohan Verma', '9898989898', ''], ['Meera Nair', '9123456780', ''],
      ['Global Tech Solutions', '9001122334', '29AABCG5678C1Z9'], ['Sunil Patil', '9765432109', ''], ['Fatima Sheikh', '9988776655', ''],
    ].map(([name, phone, gstin]) =>
      db.prepare('INSERT INTO customers (name, phone, gstin) VALUES (?,?,?)').run(name, phone, gstin).lastInsertRowid);

    // ── ~30 days of invoices ──
    const sellers = [userIds.priya, userIds.arjun, admin.id];
    const methods = ['cash', 'upi', 'upi', 'upi', 'card', 'bank'];
    let count = 0;
    for (let day = 29; day >= 0; day--) {
      const perDay = between(1, 4);
      for (let k = 0; k < perDay; k++) {
        const nLines = between(1, 3);
        const chosen = new Map();
        for (let j = 0; j < nLines; j++) {
          const p = pick(rand() < 0.65 ? products.filter(x => x.cheap) : products);
          chosen.set(p.id, (chosen.get(p.id) || 0) + (p.cheap ? between(1, 3) : 1));
        }
        const lines = [];
        for (const [pid, qty] of chosen) {
          const p = db.prepare('SELECT * FROM products WHERE id = ?').get(pid);
          if (p.stock < qty) continue;
          lines.push({ product_id: p.id, name: p.name, sku: p.sku, qty, price: p.price, tax_rate: p.tax_rate, line_total: round2(qty * p.price) });
        }
        if (!lines.length) continue;
        const subtotal = lines.reduce((t, l) => t + l.line_total, 0);
        const discount = rand() < 0.2 ? round2(Math.min(subtotal * 0.05, 2000)) : 0;
        const { subtotal: sub, tax_total, total } = computeInvoice(lines, discount);
        const roll = rand();
        const paid = roll < 0.8 ? total : roll < 0.9 ? round2(total * 0.5) : 0;
        const status = paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
        const custId = rand() < 0.55 ? pick(customerIds) : null;
        const custName = custId ? db.prepare('SELECT name FROM customers WHERE id = ?').get(custId).name : 'Walk-in Customer';
        const seller = pick(sellers);
        const when = new Date(Date.now() - day * 86400000);
        when.setHours(between(10, 20), between(0, 59), 0, 0);
        if (when > new Date()) when.setTime(Date.now() - between(5, 120) * 60000);
        const at = toSqlUtc(when);

        const number = nextNumber('invoice_prefix', 'invoice_next_no');
        const invId = db.prepare(`INSERT INTO invoices (number, customer_id, customer_name, status, subtotal, discount, tax_total, total, amount_paid, created_by, created_at)
                                  VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
          .run(number, custId, custName, status, sub, discount, tax_total, total, paid, seller, at).lastInsertRowid;
        for (const l of lines) {
          moveStock({ productId: l.product_id, change: -l.qty, type: 'sale', reference: number, userId: seller });
          db.prepare(`INSERT INTO invoice_items (invoice_id, product_id, name, sku, qty, price, tax_rate, tax_amount, line_total)
                      VALUES (?,?,?,?,?,?,?,?,?)`).run(invId, l.product_id, l.name, l.sku, l.qty, l.price, l.tax_rate, l.tax_amount, l.line_total);
        }
        if (paid > 0) {
          db.prepare('INSERT INTO payments (invoice_id, amount, method, received_by, created_at) VALUES (?,?,?,?,?)')
            .run(invId, paid, pick(methods), seller, at);
        }
        count++;
      }
    }
    // Backdate the ledger rows created above to match their invoices.
    db.exec(`UPDATE stock_movements SET created_at = (SELECT created_at FROM invoices WHERE number = stock_movements.reference)
             WHERE type = 'sale' AND reference IN (SELECT number FROM invoices)`);
    db.exec(`UPDATE stock_movements SET created_at = (SELECT received_at FROM purchase_orders WHERE number = stock_movements.reference)
             WHERE type = 'purchase' AND reference IN (SELECT number FROM purchase_orders)`);
    db.exec(`UPDATE stock_movements SET created_at = datetime('now', '-31 days') WHERE type = 'opening'`);

    // Make a couple of products low / out of stock so alerts show up.
    const low = db.prepare("SELECT id, stock, reorder_level FROM products WHERE name = 'JBL Flip 6'").get();
    if (low.stock > 2) moveStock({ productId: low.id, change: -(low.stock - 2), type: 'adjustment', reference: 'Stock count correction', note: 'Annual count', userId: userIds.kavya });
    const out = db.prepare("SELECT id, stock FROM products WHERE name = 'AirPods 4'").get();
    if (out.stock > 0) moveStock({ productId: out.id, change: -out.stock, type: 'adjustment', reference: 'Damaged', note: 'Water damage in storage', userId: userIds.kavya });

    console.log(`Seeded ${products.length} products, ${customerIds.length} customers, ${supplierIds.length} suppliers, 3 purchase orders and ${count} invoices.`);
    console.log('Demo staff (password demo1234): priya & arjun (sales), kavya (inventory)');
  })();

  db.saveNow();
})();
