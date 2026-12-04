import { useState } from 'react';
import { Modal, Field } from '../../components/ui/index.jsx';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';

const EMPTY = { name: '', phone: '', email: '', gstin: '', address: '' };

/**
 * Add / edit customer modal. Calls onSaved(customer) after a successful save.
 * Pass `customer` to edit, omit to create. `initialName` pre-fills a new customer.
 */
export default function CustomerFormModal({ customer, initialName = '', onClose, onSaved }) {
  const { toast } = useUI();
  const editing = !!customer?.id;
  const [form, setForm] = useState(() => (editing
    ? { name: customer.name || '', phone: customer.phone || '', email: customer.email || '', gstin: customer.gstin || '', address: customer.address || '' }
    : { ...EMPTY, name: initialName }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  async function submit() {
    if (!form.name.trim()) { setError('Customer name is required.'); return; }
    setSaving(true);
    setError('');
    try {
      const saved = await api(editing ? `/customers/${customer.id}` : '/customers', {
        method: editing ? 'PUT' : 'POST',
        body: form,
      });
      toast(editing ? 'Customer updated.' : `Customer "${saved.name}" added.`, 'success');
      onSaved?.(saved);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={editing ? 'Edit customer' : 'New customer'}
      onClose={onClose}
      as="form"
      onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : editing ? 'Save changes' : 'Add customer'}
        </button>
      </>}
    >
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="form-grid">
        <Field label="Name *" className="span-2">
          <input value={form.name} onChange={set('name')} placeholder="Customer or business name" maxLength={120} required />
        </Field>
        <Field label="Phone">
          <input value={form.phone} onChange={set('phone')} placeholder="10-digit mobile" inputMode="tel" maxLength={20} />
        </Field>
        <Field label="Email">
          <input type="email" value={form.email} onChange={set('email')} placeholder="name@example.com" maxLength={120} />
        </Field>
        <Field label="GSTIN" hint="15 characters, for B2B tax invoices" className="span-2">
          <input value={form.gstin} onChange={e => setForm(f => ({ ...f, gstin: e.target.value.toUpperCase() }))}
            placeholder="e.g. 29ABCDE1234F1Z5" maxLength={15} style={{ fontFamily: "'DM Mono', monospace" }} />
        </Field>
        <Field label="Address" className="span-2">
          <textarea value={form.address} onChange={set('address')} placeholder="Billing address" maxLength={300} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}
