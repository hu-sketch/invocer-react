import { useEffect, useState } from 'react';
import { Modal, Field } from '../../components/ui/index.jsx';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { getCurrencySymbol } from '../../lib/format.js';

const GST_RATES = ['0', '5', '12', '18', '28'];

const toForm = (p, defaultTax) => ({
  sku: p?.sku ?? '',
  name: p?.name ?? '',
  category_id: p?.category_id ? String(p.category_id) : '',
  unit: p?.unit ?? 'pcs',
  cost_price: p ? String(p.cost_price ?? '') : '',
  price: p ? String(p.price) : '',
  tax_rate: String(p ? p.tax_rate : (defaultTax ?? '18')),
  reorder_level: p ? String(p.reorder_level) : '5',
  opening_stock: '',
  active: p ? !!p.active : true,
});

/**
 * Create or edit a product.
 * Props: product (null = create), categories, onClose(), onSaved(product)
 */
export default function ProductFormModal({ product, categories = [], onClose, onSaved }) {
  const { toast } = useUI();
  const { settings } = useAuth();
  const isEdit = !!product;
  const [form, setForm] = useState(() => toForm(product, settings.default_tax_rate));
  const [customTax, setCustomTax] = useState(() => !GST_RATES.includes(String(product ? product.tax_rate : (settings.default_tax_rate ?? '18'))));
  const [skuHint, setSkuHint] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const sym = getCurrencySymbol();

  useEffect(() => {
    if (isEdit) return;
    let alive = true;
    api('/products-next-sku').then(r => { if (alive) setSkuHint(r.sku); }).catch(() => {});
    return () => { alive = false; };
  }, [isEdit]);

  const set = (k) => (e) => {
    const v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e;
    setForm(f => ({ ...f, [k]: v }));
  };

  const price = parseFloat(form.price);
  const cost = parseFloat(form.cost_price);
  const margin = price > 0 && cost >= 0 && !Number.isNaN(cost) ? ((price - cost) / price) * 100 : null;

  function validate() {
    const e = {};
    if (!form.name.trim()) e.name = 'Product name is required.';
    if (!(price > 0)) e.price = 'Enter a selling price greater than zero.';
    if (form.cost_price !== '' && !(cost >= 0)) e.cost_price = 'Enter a valid cost price.';
    const tax = parseFloat(form.tax_rate);
    if (Number.isNaN(tax) || tax < 0 || tax > 100) e.tax_rate = 'GST must be between 0 and 100.';
    const rl = Number(form.reorder_level);
    if (form.reorder_level === '' || !Number.isInteger(rl) || rl < 0) e.reorder_level = 'Enter a whole number (0 or more).';
    if (!isEdit && form.opening_stock !== '') {
      const os = Number(form.opening_stock);
      if (!Number.isInteger(os) || os < 0) e.opening_stock = 'Enter a whole number (0 or more).';
    }
    return e;
  }

  async function submit() {
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    const body = {
      sku: form.sku.trim(),
      name: form.name.trim(),
      category_id: form.category_id ? Number(form.category_id) : null,
      unit: form.unit.trim() || 'pcs',
      cost_price: form.cost_price === '' ? 0 : cost,
      price,
      tax_rate: parseFloat(form.tax_rate),
      reorder_level: Number(form.reorder_level),
    };
    if (isEdit) {
      if (!body.sku) body.sku = product.sku;
      body.active = form.active;
    } else {
      body.opening_stock = form.opening_stock === '' ? 0 : Number(form.opening_stock);
    }
    setSaving(true);
    try {
      const saved = await api(isEdit ? `/products/${product.id}` : '/products', { method: isEdit ? 'PUT' : 'POST', body });
      toast(isEdit ? `"${saved.name}" updated.` : `"${saved.name}" added (${saved.sku}).`, 'success');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? `Edit ${product.name}` : 'Add product'}
      size="lg"
      onClose={onClose}
      as="form"
      onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add product'}</button>
      </>}
    >
      <div className="form-grid">
        <Field label="Product name" error={errors.name} className="span-2">
          <input value={form.name} onChange={set('name')} maxLength={120} className={errors.name ? 'invalid' : ''} aria-label="Product name" />
        </Field>
        <Field label="SKU" hint={isEdit ? undefined : 'Leave blank to auto-generate.'}>
          <input value={form.sku} onChange={set('sku')} maxLength={40} placeholder={skuHint || 'Auto'} className="mono" aria-label="SKU" style={{ textTransform: 'uppercase' }} />
        </Field>
        <Field label="Category">
          <select value={form.category_id} onChange={set('category_id')} aria-label="Category">
            <option value="">Uncategorised</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Cost price" error={errors.cost_price} hint="What you pay the supplier.">
          <div className="input-group">
            <span className="addon">{sym}</span>
            <input type="number" min="0" step="0.01" value={form.cost_price} onChange={set('cost_price')} placeholder="0.00" aria-label="Cost price" className={errors.cost_price ? 'invalid' : ''} />
          </div>
        </Field>
        <Field label="Selling price" error={errors.price} hint="Before GST.">
          <div className="input-group">
            <span className="addon">{sym}</span>
            <input type="number" min="0.01" step="0.01" value={form.price} onChange={set('price')} placeholder="0.00" aria-label="Selling price" className={errors.price ? 'invalid' : ''} />
          </div>
        </Field>
        <Field label="GST rate" error={errors.tax_rate}>
          <div className="row">
            <select
              value={customTax ? 'custom' : form.tax_rate}
              onChange={e => {
                if (e.target.value === 'custom') { setCustomTax(true); }
                else { setCustomTax(false); setForm(f => ({ ...f, tax_rate: e.target.value })); }
              }}
              aria-label="GST rate"
            >
              {GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
              <option value="custom">Custom…</option>
            </select>
            {customTax && (
              <div className="input-group" style={{ maxWidth: 130 }}>
                <input type="number" min="0" max="100" step="0.01" value={form.tax_rate} onChange={set('tax_rate')} aria-label="Custom GST rate" />
                <span className="addon">%</span>
              </div>
            )}
          </div>
        </Field>
        <Field label="Margin">
          <div style={{ padding: '9px 12px', borderRadius: 'var(--radius-sm)', border: '1px dashed var(--border)', background: 'var(--bg)' }}>
            {margin === null
              ? <span className="muted">Enter prices to see margin</span>
              : <span className={`strong ${margin < 0 ? 'text-danger' : margin < 10 ? 'text-warning' : 'text-success'}`}>
                  {margin.toFixed(1)}% · {sym}{(price - (cost || 0)).toFixed(2)} per unit
                </span>}
          </div>
        </Field>
        <Field label="Unit" hint="e.g. pcs, kg, box">
          <input value={form.unit} onChange={set('unit')} maxLength={12} aria-label="Unit" />
        </Field>
        <Field label="Reorder level" error={errors.reorder_level} hint="Flagged as low stock at or below this.">
          <input type="number" min="0" step="1" value={form.reorder_level} onChange={set('reorder_level')} aria-label="Reorder level" className={errors.reorder_level ? 'invalid' : ''} />
        </Field>
        {!isEdit ? (
          <Field label="Opening stock" error={errors.opening_stock} hint="Recorded in the stock ledger.">
            <input type="number" min="0" step="1" value={form.opening_stock} onChange={set('opening_stock')} placeholder="0" aria-label="Opening stock" className={errors.opening_stock ? 'invalid' : ''} />
          </Field>
        ) : (
          <Field label="Status" hint="Archived products can't be sold or ordered.">
            <label className="checkbox-row" style={{ paddingTop: 8 }}>
              <input type="checkbox" checked={form.active} onChange={set('active')} /> Active
            </label>
          </Field>
        )}
      </div>
      {isEdit && (
        <p className="tiny muted">To change quantity on hand, use <strong>Adjust stock</strong> so the change is recorded in the ledger.</p>
      )}
    </Modal>
  );
}
