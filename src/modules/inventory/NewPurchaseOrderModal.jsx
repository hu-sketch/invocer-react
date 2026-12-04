import { useMemo, useState } from 'react';
import { Modal, Field, Loading } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { money, int, getCurrencySymbol } from '../../lib/format.js';
import SupplierFormModal from './SupplierFormModal.jsx';

let lineKey = 0;
const newLine = (product) => ({
  key: ++lineKey,
  product_id: product ? String(product.id) : '',
  qty: product ? String(Math.max((product.reorder_level || 0) * 2 - Math.max(product.stock, 0), 1)) : '1',
  cost_price: product ? String(product.cost_price ?? '') : '',
});

/**
 * Create a purchase order.
 * Props: initialProductIds (prefill lines), initialSupplierId, onClose(), onCreated(po)
 */
export default function NewPurchaseOrderModal({ initialProductIds = [], initialSupplierId = '', onClose, onCreated }) {
  const { toast } = useUI();
  const suppliers = useApi('/suppliers');
  const products = useApi('/products');
  const [supplierId, setSupplierId] = useState(String(initialSupplierId || ''));
  const [lines, setLines] = useState(null); // initialised once products load
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [addingSupplier, setAddingSupplier] = useState(false);
  const sym = getCurrencySymbol();

  const productById = useMemo(() => Object.fromEntries((products.data || []).map(p => [String(p.id), p])), [products.data]);

  // Initialise lines once the product list is available.
  if (lines === null && products.data) {
    const pre = initialProductIds.map(id => productById[String(id)]).filter(Boolean);
    setLines(pre.length ? pre.map(newLine) : [newLine()]);
  }

  const items = lines || [];
  const total = items.reduce((s, l) => {
    const q = parseInt(l.qty, 10), c = parseFloat(l.cost_price);
    return s + (q > 0 && c >= 0 ? q * c : 0);
  }, 0);

  function updateLine(key, patch) {
    setLines(ls => ls.map(l => {
      if (l.key !== key) return l;
      const next = { ...l, ...patch };
      // Prefill cost from the product when a product is picked.
      if (patch.product_id !== undefined && patch.product_id !== l.product_id) {
        const p = productById[patch.product_id];
        next.cost_price = p ? String(p.cost_price ?? '') : '';
      }
      return next;
    }));
  }

  async function submit() {
    const e = {};
    if (!supplierId) e.supplier = 'Choose a supplier.';
    const chosen = items.filter(l => l.product_id);
    if (!chosen.length) e.lines = 'Add at least one product.';
    const seen = new Set();
    for (const l of chosen) {
      const q = Number(l.qty), c = Number(l.cost_price);
      if (!Number.isInteger(q) || q < 1) e[`qty-${l.key}`] = 'Whole number ≥ 1';
      if (l.cost_price === '' || !(c >= 0)) e[`cost-${l.key}`] = 'Required';
      if (seen.has(l.product_id)) e[`prod-${l.key}`] = 'Already on this order';
      seen.add(l.product_id);
    }
    setErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    try {
      const po = await api('/purchase-orders', {
        method: 'POST',
        body: {
          supplier_id: Number(supplierId),
          items: chosen.map(l => ({ product_id: Number(l.product_id), qty: Number(l.qty), cost_price: Number(l.cost_price) })),
          notes: notes.trim(),
        },
      });
      toast(`Purchase order ${po.number} created.`, 'success');
      onCreated?.(po);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const loading = (suppliers.loading && !suppliers.data) || (products.loading && !products.data);
  const noSuppliers = suppliers.data && suppliers.data.length === 0;

  return (
    <>
      <Modal
        title="New purchase order"
        size="lg"
        onClose={onClose}
        as="form"
        onSubmit={submit}
        footer={<>
          <div className="grow" style={{ flex: 1 }}>
            <span className="muted small">Total </span><span className="strong">{money(total)}</span>
          </div>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving || loading}>{saving ? 'Creating…' : 'Create purchase order'}</button>
        </>}
      >
        {loading ? <Loading /> : suppliers.error || products.error ? (
          <div className="alert alert-error">{(suppliers.error || products.error).message}</div>
        ) : (
          <>
            <Field label="Supplier" error={errors.supplier}>
              {noSuppliers ? (
                <div className="alert alert-info" style={{ marginBottom: 0 }}>
                  You haven't added any suppliers yet.{' '}
                  <button type="button" className="link-btn" onClick={() => setAddingSupplier(true)}>Add a supplier</button>
                </div>
              ) : (
                <div className="row">
                  <select value={supplierId} onChange={e => setSupplierId(e.target.value)} className={errors.supplier ? 'invalid' : ''} aria-label="Supplier">
                    <option value="">Select a supplier…</option>
                    {suppliers.data.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <button type="button" className="btn" onClick={() => setAddingSupplier(true)} title="Add a new supplier">＋ New</button>
                </div>
              )}
            </Field>

            <div className="field-label">Items</div>
            {errors.lines && <div className="field-error mb-1">{errors.lines}</div>}
            <div className="table-wrap mb-1">
              <table>
                <thead>
                  <tr>
                    <th style={{ minWidth: 220 }}>Product</th>
                    <th className="num" style={{ width: 100 }}>Qty</th>
                    <th className="num" style={{ width: 140 }}>Unit cost</th>
                    <th className="num">Amount</th>
                    <th aria-label="Remove" />
                  </tr>
                </thead>
                <tbody>
                  {items.map(l => {
                    const p = productById[l.product_id];
                    const q = parseInt(l.qty, 10), c = parseFloat(l.cost_price);
                    return (
                      <tr key={l.key}>
                        <td>
                          <select value={l.product_id} onChange={e => updateLine(l.key, { product_id: e.target.value })}
                            className={errors[`prod-${l.key}`] ? 'invalid' : ''} aria-label="Product">
                            <option value="">Select product…</option>
                            {(products.data || []).map(pr => (
                              <option key={pr.id} value={pr.id}>{pr.name} ({pr.sku})</option>
                            ))}
                          </select>
                          {errors[`prod-${l.key}`] ? <div className="field-error">{errors[`prod-${l.key}`]}</div>
                            : p && <div className="cell-sub">In stock: {int(p.stock)} {p.unit} · reorder at {int(p.reorder_level)}</div>}
                        </td>
                        <td>
                          <input type="number" min="1" step="1" value={l.qty} onChange={e => updateLine(l.key, { qty: e.target.value })}
                            className={`text-right${errors[`qty-${l.key}`] ? ' invalid' : ''}`} aria-label="Quantity" />
                        </td>
                        <td>
                          <div className="input-group">
                            <span className="addon">{sym}</span>
                            <input type="number" min="0" step="0.01" value={l.cost_price} onChange={e => updateLine(l.key, { cost_price: e.target.value })}
                              className={`text-right${errors[`cost-${l.key}`] ? ' invalid' : ''}`} aria-label="Unit cost" />
                          </div>
                        </td>
                        <td className="num mono">{q > 0 && c >= 0 ? money(q * c) : '—'}</td>
                        <td className="actions">
                          <button type="button" className="btn btn-ghost btn-icon" aria-label="Remove line"
                            onClick={() => setLines(ls => (ls.length > 1 ? ls.filter(x => x.key !== l.key) : [newLine()]))}>✕</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button type="button" className="btn btn-sm mb-2" onClick={() => setLines(ls => [...ls, newLine()])}>＋ Add line</button>

            <Field label="Notes" hint="Optional — delivery instructions, terms, etc.">
              <textarea value={notes} onChange={e => setNotes(e.target.value)} maxLength={500} rows={2} aria-label="Notes" />
            </Field>
          </>
        )}
      </Modal>

      {addingSupplier && (
        <SupplierFormModal
          supplier={null}
          onClose={() => setAddingSupplier(false)}
          onSaved={(s) => { suppliers.reload(); setSupplierId(String(s.id)); }}
        />
      )}
    </>
  );
}
