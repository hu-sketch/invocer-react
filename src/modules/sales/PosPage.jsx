import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader, Card, Field, StockBadge, AsyncBlock, EmptyState, Badge, Spinner } from '../../components/ui/index.jsx';
import { useApi, useDebounced } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { money, getCurrencySymbol } from '../../lib/format.js';
import { computeInvoice, taxBreakdown, round2 } from '../../lib/invoiceMath.js';
import CustomerFormModal from './CustomerFormModal.jsx';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
];

export default function PosPage() {
  const navigate = useNavigate();
  const { toast, confirm } = useUI();
  const { settings, hasRole } = useAuth();
  const isAdmin = hasRole('admin');
  const maxPct = Number(settings.max_discount_pct) || 0;
  const sym = getCurrencySymbol();

  // ── Products ──
  const { data: products, loading, error, reload } = useApi('/products');
  const [search, setSearch] = useState('');
  const searchRef = useRef(null);

  const filtered = useMemo(() => {
    const list = products || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(p => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q));
  }, [products, search]);

  // ── Cart ──
  const [cart, setCart] = useState([]);
  const inCart = (id) => cart.find(l => l.product_id === id)?.qty || 0;

  function addProduct(p) {
    if (p.stock <= 0) { toast(`"${p.name}" is out of stock.`, 'error'); return; }
    const current = inCart(p.id);
    if (current >= p.stock) { toast(`Only ${p.stock} ${p.unit} of "${p.name}" in stock.`, 'error'); return; }
    setCart(prev => current
      ? prev.map(l => (l.product_id === p.id ? { ...l, qty: l.qty + 1 } : l))
      : [...prev, { product_id: p.id, name: p.name, sku: p.sku, unit: p.unit, price: p.price, tax_rate: p.tax_rate, stock: p.stock, qty: 1 }]);
  }

  function setQty(id, qty) {
    setCart(prev => prev.map(l => {
      if (l.product_id !== id) return l;
      const n = Math.max(1, Math.min(Number.isFinite(qty) ? Math.floor(qty) : 1, l.stock));
      return { ...l, qty: n };
    }));
  }

  const removeLine = (id) => setCart(prev => prev.filter(l => l.product_id !== id));

  function onSearchKey(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = (products || []).find(p => p.sku.toLowerCase() === q);
    const pick = exact || filtered.find(p => p.stock > 0) || filtered[0];
    if (!pick) { toast(`No product matches "${search.trim()}".`, 'error'); return; }
    addProduct(pick);
    setSearch('');
    searchRef.current?.querySelector('input')?.focus();
  }

  // ── Customer ──
  const [customer, setCustomer] = useState(null);
  const [walkInName, setWalkInName] = useState('');
  const [custQuery, setCustQuery] = useState('');
  const debouncedCust = useDebounced(custQuery, 250);
  const [custResults, setCustResults] = useState([]);
  const [custSearching, setCustSearching] = useState(false);
  const [showNewCustomer, setShowNewCustomer] = useState(false);

  useEffect(() => {
    const q = debouncedCust.trim();
    if (!q || customer) { setCustResults([]); return; }
    let cancelled = false;
    setCustSearching(true);
    api('/customers', { query: { q } })
      .then(rows => { if (!cancelled) setCustResults(rows.slice(0, 6)); })
      .catch(() => { if (!cancelled) setCustResults([]); })
      .finally(() => { if (!cancelled) setCustSearching(false); });
    return () => { cancelled = true; };
  }, [debouncedCust, customer]);

  function selectCustomer(c) {
    setCustomer(c);
    setCustQuery('');
    setCustResults([]);
  }

  // ── Discount ──
  const [discMode, setDiscMode] = useState('amount'); // 'amount' | 'percent'
  const [discValue, setDiscValue] = useState('');

  const rawSubtotal = round2(cart.reduce((s, l) => s + l.qty * l.price, 0));
  const discountAmount = (() => {
    const v = Math.max(Number(discValue) || 0, 0);
    return round2(discMode === 'percent' ? (rawSubtotal * Math.min(v, 100)) / 100 : v);
  })();
  const maxDiscount = round2((rawSubtotal * maxPct) / 100);
  const discountError =
    discountAmount > rawSubtotal ? 'Discount cannot exceed the subtotal.'
    : !isAdmin && discountAmount > maxDiscount + 0.005 ? `Your limit is ${maxPct}% (${money(maxDiscount)}).`
    : '';

  const totals = useMemo(() => computeInvoice(cart, discountError ? 0 : discountAmount), [cart, discountAmount, discountError]);
  const gst = useMemo(() => taxBreakdown(totals.lines, totals.subtotal, totals.discount).filter(t => t.tax > 0), [totals]);

  // ── Payment ──
  const [collect, setCollect] = useState(true);
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [amountTouched, setAmountTouched] = useState(false);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!amountTouched) setAmount(totals.total ? totals.total.toFixed(2) : '');
  }, [totals.total, amountTouched]);

  const payAmount = collect ? round2(Number(amount) || 0) : 0;
  const paymentError = collect && payAmount > totals.total + 0.005 ? 'Amount cannot exceed the invoice total.'
    : collect && payAmount < 0 ? 'Enter a valid amount.' : '';
  const balance = round2(totals.total - payAmount);

  // ── Submit ──
  const [saving, setSaving] = useState(false);
  const canSubmit = cart.length > 0 && !discountError && !paymentError && !saving;

  async function submit() {
    if (!cart.length) { toast('Add at least one product.', 'error'); return; }
    if (discountError || paymentError) { toast(discountError || paymentError, 'error'); return; }
    setSaving(true);
    try {
      const body = {
        items: cart.map(l => ({ product_id: l.product_id, qty: l.qty })),
        discount: totals.discount,
        notes: notes.trim(),
        ...(customer ? { customer_id: customer.id } : { customer_name: walkInName.trim() }),
        ...(collect && payAmount > 0 ? { payment: { amount: payAmount, method, reference: reference.trim() } } : {}),
      };
      const inv = await api('/invoices', { method: 'POST', body });
      toast(`Invoice ${inv.number} created · ${money(inv.total)}`, 'success');
      navigate(`/app/sales/invoices/${inv.id}`);
    } catch (e) {
      toast(e.message, 'error');
      reload(); // stock may have changed
    } finally {
      setSaving(false);
    }
  }

  async function clearCart() {
    if (!cart.length) return;
    const ok = await confirm({ title: 'Clear this sale?', message: 'All items, discount and payment details will be removed.', confirmText: 'Clear sale', danger: true });
    if (!ok) return;
    setCart([]);
    setDiscValue('');
    setAmountTouched(false);
    setReference('');
    setNotes('');
  }

  return (
    <>
      <PageHeader
        title="New invoice"
        subtitle="Scan or search products, pick a customer, and take payment."
        breadcrumb={[{ label: 'Sales' }, { label: 'Invoices', to: '/app/sales/invoices' }, { label: 'New' }]}
        actions={cart.length > 0 && <button className="btn" onClick={clearCart}>Clear sale</button>}
      />

      <div className="grid-main-side">
        {/* ── Left: products + cart ── */}
        <div className="stack">
          <Card title="Products" subtitle="Press Enter to add the first match. Works with barcode scanners that type the SKU.">
            <div ref={searchRef} className="mb-2">
              <div className="search-input">
                <input
                  type="search" value={search} autoFocus
                  onChange={e => setSearch(e.target.value)} onKeyDown={onSearchKey}
                  placeholder="Search by name or SKU…" aria-label="Search products"
                />
              </div>
            </div>
            <AsyncBlock loading={loading && !products} error={error} onRetry={reload}>
              {!filtered.length ? (
                <EmptyState icon="🔍" title={products?.length ? 'No matches' : 'No products yet'}
                  message={products?.length ? 'Try a different name or SKU.' : 'Ask your inventory team to add products first.'} />
              ) : (
                <div className="table-wrap table-scroll" style={{ maxHeight: 340 }}>
                  <table>
                    <thead>
                      <tr><th>Product</th><th className="num">Price</th><th className="center">GST</th><th>Stock</th><th /></tr>
                    </thead>
                    <tbody>
                      {filtered.map(p => {
                        const left = p.stock - inCart(p.id);
                        return (
                          <tr key={p.id} className={p.stock <= 0 ? 'dimmed' : ''}>
                            <td>
                              <div className="cell-title">{p.name}</div>
                              <div className="cell-sub mono">{p.sku}{p.category_name ? ` · ${p.category_name}` : ''}</div>
                            </td>
                            <td className="num">{money(p.price)}</td>
                            <td className="center small">{p.tax_rate}%</td>
                            <td><StockBadge stock={p.stock} reorder={p.reorder_level} unit={p.unit} /></td>
                            <td className="actions">
                              <button className="btn btn-sm btn-primary" disabled={left <= 0}
                                onClick={() => addProduct(p)} aria-label={`Add ${p.name}`}>
                                {p.stock <= 0 ? 'Out' : left <= 0 ? 'Max' : '+ Add'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </AsyncBlock>
          </Card>

          <Card title={`Cart${cart.length ? ` · ${cart.length} item${cart.length > 1 ? 's' : ''}` : ''}`} flush>
            {!cart.length ? (
              <EmptyState icon="🛒" title="Cart is empty" message="Add products from the list above." />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Item</th><th className="center">Qty</th><th className="num">Rate</th><th className="num">Amount</th><th /></tr>
                  </thead>
                  <tbody>
                    {totals.lines.map(l => (
                      <tr key={l.product_id}>
                        <td>
                          <div className="cell-title">{l.name}</div>
                          <div className="cell-sub"><span className="mono">{l.sku}</span> · GST {l.tax_rate}% · {l.stock} in stock</div>
                        </td>
                        <td className="center">
                          <div className="row" style={{ justifyContent: 'center', gap: 4 }}>
                            <button className="btn btn-sm btn-icon" onClick={() => setQty(l.product_id, l.qty - 1)}
                              disabled={l.qty <= 1} aria-label={`Decrease ${l.name}`}>−</button>
                            <input type="number" min={1} max={l.stock} value={l.qty}
                              onChange={e => setQty(l.product_id, parseInt(e.target.value, 10))}
                              aria-label={`Quantity of ${l.name}`}
                              style={{ width: 64, textAlign: 'center', padding: '5px 4px' }} />
                            <button className="btn btn-sm btn-icon" onClick={() => setQty(l.product_id, l.qty + 1)}
                              disabled={l.qty >= l.stock} aria-label={`Increase ${l.name}`}>+</button>
                          </div>
                        </td>
                        <td className="num">{money(l.price)}</td>
                        <td className="num strong">{money(l.line_total)}</td>
                        <td className="actions">
                          <button className="btn btn-sm btn-ghost" onClick={() => removeLine(l.product_id)} aria-label={`Remove ${l.name}`}>✕</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* ── Right: customer, totals, payment ── */}
        <div className="stack">
          <Card title="Customer" actions={!customer && (
            <button className="btn btn-sm" onClick={() => setShowNewCustomer(true)}>+ New</button>
          )}>
            {customer ? (
              <div className="row-between" style={{ alignItems: 'flex-start' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="strong truncate">{customer.name}</div>
                  <div className="small muted">{[customer.phone, customer.email].filter(Boolean).join(' · ') || 'No contact details'}</div>
                  {customer.gstin && <div className="tiny muted mono">GSTIN {customer.gstin}</div>}
                  {customer.outstanding > 0 && (
                    <div className="mt-1"><Badge color="amber">Outstanding {money(customer.outstanding)}</Badge></div>
                  )}
                </div>
                <button className="btn btn-sm btn-ghost" onClick={() => setCustomer(null)}>Change</button>
              </div>
            ) : (
              <>
                <Field label="Find saved customer">
                  <div style={{ position: 'relative' }}>
                    <div className="search-input">
                      <input type="search" value={custQuery} onChange={e => setCustQuery(e.target.value)}
                        placeholder="Name, phone or email" aria-label="Search customers" />
                    </div>
                    {custQuery.trim() && (
                      <div className="dropdown-menu" style={{ left: 0, right: 0, minWidth: 0 }}>
                        {custSearching && !custResults.length ? (
                          <div className="dropdown-item muted"><Spinner small /> Searching…</div>
                        ) : custResults.length ? custResults.map(c => (
                          <button type="button" key={c.id} className="dropdown-item" onClick={() => selectCustomer(c)}>
                            <span className="truncate" style={{ flex: 1 }}>
                              <span className="strong">{c.name}</span>
                              {c.phone && <span className="muted small"> · {c.phone}</span>}
                            </span>
                          </button>
                        )) : (
                          <button type="button" className="dropdown-item" onClick={() => setShowNewCustomer(true)}>
                            + Add "{custQuery.trim()}" as a new customer
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </Field>
                <Field label="Or walk-in name" hint="Leave blank for “Walk-in Customer”.">
                  <input value={walkInName} onChange={e => setWalkInName(e.target.value)} placeholder="Walk-in Customer" maxLength={120} />
                </Field>
              </>
            )}
          </Card>

          <Card title="Summary">
            <Field label="Discount" error={discountError}
              hint={!isAdmin ? `Up to ${maxPct}% without admin approval.` : undefined}>
              <div className="input-group">
                <input type="number" min={0} step="0.01" value={discValue}
                  onChange={e => setDiscValue(e.target.value)} placeholder="0"
                  className={discountError ? 'invalid' : ''} aria-label="Discount value" />
                <select value={discMode} onChange={e => setDiscMode(e.target.value)} aria-label="Discount type"
                  style={{ width: 72, borderRadius: '0 var(--radius-sm) var(--radius-sm) 0', borderLeft: 0 }}>
                  <option value="amount">{sym}</option>
                  <option value="percent">%</option>
                </select>
              </div>
            </Field>

            <div className="totals">
              <div className="row-between"><span className="muted">Subtotal</span><span>{money(totals.subtotal)}</span></div>
              {totals.discount > 0 && (
                <div className="row-between"><span className="muted">Discount</span><span className="text-success">− {money(totals.discount)}</span></div>
              )}
              {gst.map(t => (
                <div className="row-between" key={t.rate}>
                  <span className="muted">GST @ {t.rate}% <span className="tiny">on {money(t.taxable)}</span></span>
                  <span>{money(t.tax)}</span>
                </div>
              ))}
              <div className="row-between grand"><span>Total</span><span>{money(totals.total)}</span></div>
            </div>
          </Card>

          <Card title="Payment">
            <label className="checkbox-row mb-1">
              <input type="checkbox" checked={collect} onChange={e => setCollect(e.target.checked)} />
              Collect payment now
            </label>
            {collect ? (
              <>
                <div className="form-grid mt-1">
                  <Field label="Method">
                    <select value={method} onChange={e => setMethod(e.target.value)}>
                      {METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Amount" error={paymentError}>
                    <input type="number" min={0} step="0.01" value={amount}
                      onChange={e => { setAmount(e.target.value); setAmountTouched(true); }}
                      className={paymentError ? 'invalid' : ''} />
                  </Field>
                </div>
                {method !== 'cash' && (
                  <Field label="Reference" hint="UPI txn ID, card slip or cheque number">
                    <input value={reference} onChange={e => setReference(e.target.value)} maxLength={80} placeholder="Optional" />
                  </Field>
                )}
                {amountTouched && (
                  <button type="button" className="link-btn small mb-1" onClick={() => setAmountTouched(false)}>
                    Reset to full amount
                  </button>
                )}
              </>
            ) : (
              <p className="small muted mb-1">This will be saved as a credit sale. You can record payment later from the invoice.</p>
            )}
            {cart.length > 0 && (
              <div className="row-between small" style={{ marginTop: 4 }}>
                <span className="muted">{balance > 0.005 ? 'Balance due after this sale' : 'Status'}</span>
                {balance > 0.005
                  ? <span className="strong text-danger">{money(balance)}</span>
                  : <Badge color="green">Fully paid</Badge>}
              </div>
            )}
            <hr className="divider" />
            <Field label="Notes">
              <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} maxLength={500} placeholder="Printed on the invoice (optional)" />
            </Field>
            <button className="btn btn-primary btn-lg btn-block" onClick={submit} disabled={!canSubmit}>
              {saving ? 'Creating invoice…' : cart.length ? `Create invoice · ${money(totals.total)}` : 'Create invoice'}
            </button>
          </Card>
        </div>
      </div>

      {showNewCustomer && (
        <CustomerFormModal
          initialName={custQuery.trim()}
          onClose={() => setShowNewCustomer(false)}
          onSaved={(c) => { setShowNewCustomer(false); selectCustomer(c); }}
        />
      )}
    </>
  );
}
