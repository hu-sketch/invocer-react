import { useState } from 'react';
import { Modal, Field, StockBadge } from '../../components/ui/index.jsx';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { int } from '../../lib/format.js';

const REASONS = [
  { value: 'count',    label: 'Stock count correction' },
  { value: 'damaged',  label: 'Damaged' },
  { value: 'lost',     label: 'Lost / stolen' },
  { value: 'returned', label: 'Customer return' },
  { value: 'other',    label: 'Other' },
];

/**
 * Record a manual stock adjustment.
 * Props:
 *   product   – preselected product (optional)
 *   products  – list to pick from when no product is preselected
 *   onClose()
 *   onSaved({ product_id, stock })
 */
export default function AdjustStockModal({ product: initialProduct, products = [], onClose, onSaved }) {
  const { toast } = useUI();
  const [productId, setProductId] = useState(initialProduct ? String(initialProduct.id) : '');
  const [mode, setMode] = useState('add');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('count');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const product = initialProduct || products.find(p => String(p.id) === productId);
  const n = parseInt(qty, 10);
  const change = Number.isInteger(n) && n > 0 ? (mode === 'add' ? n : -n) : 0;
  const resulting = product ? product.stock + change : null;

  async function submit() {
    const errs = {};
    if (!product) errs.product = 'Choose a product.';
    if (!Number.isInteger(n) || n <= 0 || String(n) !== String(qty).trim()) errs.qty = 'Enter a whole number greater than zero.';
    if (product && resulting < 0) errs.qty = `Only ${int(product.stock)} in stock — can't remove ${int(n)}.`;
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSaving(true);
    try {
      const res = await api('/stock/adjust', {
        method: 'POST',
        body: { product_id: product.id, change, reason, note: note.trim() },
      });
      toast(`Stock for "${product.name}" is now ${int(res.stock)}.`, 'success');
      onSaved?.(res);
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="Adjust stock"
      onClose={onClose}
      as="form"
      onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save adjustment'}</button>
      </>}
    >
      {initialProduct ? (
        <div className="row-between mb-2" style={{ padding: '10px 12px', background: 'var(--bg)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
          <div>
            <div className="cell-title">{initialProduct.name}</div>
            <div className="cell-sub mono">{initialProduct.sku}</div>
          </div>
          <StockBadge stock={initialProduct.stock} reorder={initialProduct.reorder_level} unit={initialProduct.unit} />
        </div>
      ) : (
        <Field label="Product" error={errors.product}>
          <select value={productId} onChange={e => setProductId(e.target.value)} className={errors.product ? 'invalid' : ''} aria-label="Product">
            <option value="">Select a product…</option>
            {products.map(p => (
              <option key={p.id} value={p.id}>{p.name} ({p.sku}) — {int(p.stock)} in stock</option>
            ))}
          </select>
        </Field>
      )}

      <Field label="Adjustment">
        <div className="row" role="radiogroup" aria-label="Adjustment direction">
          <button type="button" className={`btn btn-sm${mode === 'add' ? ' btn-success' : ''}`} aria-pressed={mode === 'add'} onClick={() => setMode('add')}>＋ Add stock</button>
          <button type="button" className={`btn btn-sm${mode === 'remove' ? ' btn-danger' : ''}`} aria-pressed={mode === 'remove'} onClick={() => setMode('remove')}>− Remove stock</button>
        </div>
      </Field>

      <div className="form-grid">
        <Field label="Quantity" error={errors.qty}>
          <input type="number" min="1" step="1" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)}
            className={errors.qty ? 'invalid' : ''} placeholder="0" aria-label="Quantity" />
        </Field>
        <Field label="Reason">
          <select value={reason} onChange={e => setReason(e.target.value)} aria-label="Reason">
            {REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
      </div>

      <Field label="Note" hint="Optional — e.g. who counted, damage details.">
        <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={200} rows={2} aria-label="Note" />
      </Field>

      {product && (
        <div className="totals" style={{ background: 'var(--bg)', padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
          <div className="row-between"><span className="muted">Current stock</span><span className="mono">{int(product.stock)} {product.unit}</span></div>
          <div className="row-between">
            <span className="muted">Change</span>
            <span className={`mono ${change > 0 ? 'text-success' : change < 0 ? 'text-danger' : ''}`}>{change > 0 ? '+' : ''}{int(change)}</span>
          </div>
          <div className="row-between strong">
            <span>Resulting balance</span>
            <span className={`mono ${resulting < 0 ? 'text-danger' : ''}`}>{int(resulting)} {product.unit}</span>
          </div>
        </div>
      )}
    </Modal>
  );
}
