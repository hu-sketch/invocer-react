import { useState } from 'react';
import { Modal, Field } from '../../components/ui/index.jsx';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';

/** Create or edit a supplier. Props: supplier (null = create), onClose(), onSaved(supplier) */
export default function SupplierFormModal({ supplier, onClose, onSaved }) {
  const { toast } = useUI();
  const isEdit = !!supplier;
  const [form, setForm] = useState({
    name: supplier?.name ?? '',
    contact_person: supplier?.contact_person ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    gstin: supplier?.gstin ?? '',
    address: supplier?.address ?? '',
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  async function submit() {
    const e = {};
    if (!form.name.trim()) e.name = 'Supplier name is required.';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Enter a valid email address.';
    if (form.phone.trim() && !/^\+?\d{7,15}$/.test(form.phone.replace(/[\s-]/g, ''))) e.phone = 'Enter a valid phone number.';
    if (form.gstin.trim() && !/^[0-9A-Za-z]{15}$/.test(form.gstin.trim())) e.gstin = 'GSTIN must be 15 letters/digits.';
    setErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    try {
      const saved = await api(isEdit ? `/suppliers/${supplier.id}` : '/suppliers', {
        method: isEdit ? 'PUT' : 'POST',
        body: Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()])),
      });
      toast(isEdit ? `"${saved.name}" updated.` : `Supplier "${saved.name}" added.`, 'success');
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
      title={isEdit ? `Edit ${supplier.name}` : 'Add supplier'}
      onClose={onClose}
      as="form"
      onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add supplier'}</button>
      </>}
    >
      <div className="form-grid">
        <Field label="Supplier name" error={errors.name} className="span-2">
          <input value={form.name} onChange={set('name')} maxLength={120} className={errors.name ? 'invalid' : ''} aria-label="Supplier name" />
        </Field>
        <Field label="Contact person">
          <input value={form.contact_person} onChange={set('contact_person')} maxLength={100} aria-label="Contact person" />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <input type="tel" value={form.phone} onChange={set('phone')} maxLength={20} className={errors.phone ? 'invalid' : ''} aria-label="Phone" />
        </Field>
        <Field label="Email" error={errors.email}>
          <input type="email" value={form.email} onChange={set('email')} maxLength={120} className={errors.email ? 'invalid' : ''} aria-label="Email" />
        </Field>
        <Field label="GSTIN" error={errors.gstin}>
          <input value={form.gstin} onChange={set('gstin')} maxLength={15} className={`mono${errors.gstin ? ' invalid' : ''}`} style={{ textTransform: 'uppercase' }} aria-label="GSTIN" />
        </Field>
        <Field label="Address" className="span-2">
          <textarea value={form.address} onChange={set('address')} maxLength={300} rows={2} aria-label="Address" />
        </Field>
      </div>
    </Modal>
  );
}
