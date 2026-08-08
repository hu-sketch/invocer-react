import { useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { fmt } from '../utils.js';

export default function Inventory({ search = '' }) {
  const { inventory, addInventoryItem, updateInventoryItem, deleteInventoryItem, toast } = useApp();

  const [form, setForm]     = useState({ name: '', price: '', qty: '' });
  const [editId, setEditId] = useState(null);
  const [saving, setSaving] = useState(false);

  const filtered = inventory.filter(it =>
    it.name.toLowerCase().includes(search.toLowerCase())
  );

  function startEdit(item) {
    setEditId(item.id);
    setForm({ name: item.name, price: item.price, qty: item.qty });
  }

  function cancelEdit() {
    setEditId(null);
    setForm({ name: '', price: '', qty: '' });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const name  = form.name.trim();
    const price = parseFloat(form.price);
    const qty   = parseInt(form.qty, 10);

    if (!name)            { toast('Item name is required.',     'error'); return; }
    if (!price || price <= 0) { toast('Enter a valid price.',       'error'); return; }
    if (isNaN(qty) || qty < 0){ toast('Enter a valid quantity.',    'error'); return; }

    setSaving(true);
    try {
      if (editId) {
        await updateInventoryItem(editId, { name, price, qty });
        toast(`"${name}" updated.`, 'success');
        setEditId(null);
      } else {
        await addInventoryItem(name, price, qty);
        toast(`"${name}" added to inventory.`, 'success');
      }
      setForm({ name: '', price: '', qty: '' });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item) {
    if (!confirm(`Delete "${item.name}" from inventory?`)) return;
    try {
      await deleteInventoryItem(item.id);
      toast(`"${item.name}" removed.`, 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <section className="card">
      <div className="section-header">
        <h2>Inventory</h2>
        <span className="small">Add, edit and manage stock</span>
      </div>

      {/* Form */}
      <form className="grid-form" onSubmit={handleSubmit}>
        <input
          placeholder="Item name"
          value={form.name}
          onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
          required
          autoComplete="off"
        />
        <input
          placeholder="Price (₹)"
          type="number"
          min="0.01"
          step="0.01"
          value={form.price}
          onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
          required
        />
        <input
          placeholder="Qty"
          type="number"
          min="0"
          value={form.qty}
          onChange={e => setForm(f => ({ ...f, qty: e.target.value }))}
          required
        />
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : editId ? 'Update' : 'Add'}
          </button>
          {editId && (
            <button type="button" className="btn" onClick={cancelEdit}>Cancel</button>
          )}
        </div>
      </form>

      {/* Table */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th className="td-center">Price (₹)</th>
              <th className="td-center">Qty</th>
              <th className="td-center">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="empty-state">
                  <p>{search ? 'No items match your search.' : 'No items yet — add your first product above.'}</p>
                </td>
              </tr>
            ) : filtered.map(it => (
              <tr key={it.id}>
                <td>{it.name}</td>
                <td className="td-center mono">₹{fmt(it.price)}</td>
                <td className="td-center">
                  {it.qty <= 0
                    ? <span className="badge badge-red">Out of Stock</span>
                    : it.qty <= 3
                      ? <span className="badge badge-amber">{it.qty} ⚠</span>
                      : <span className="badge badge-green">{it.qty}</span>
                  }
                </td>
                <td className="td-center td-nowrap">
                  <button
                    className="btn"
                    style={{ fontSize:12, padding:'5px 10px', marginRight:4 }}
                    onClick={() => startEdit(it)}
                  >
                    Edit
                  </button>
                  <button
                    className="btn btn-danger"
                    style={{ fontSize:12, padding:'5px 10px' }}
                    onClick={() => handleDelete(it)}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
