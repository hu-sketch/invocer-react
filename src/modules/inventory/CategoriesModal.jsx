import { useState } from 'react';
import { Modal, EmptyState } from '../../components/ui/index.jsx';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { int } from '../../lib/format.js';

/** Add, rename and delete product categories. Props: categories, onClose(), onChanged() */
export default function CategoriesModal({ categories = [], onClose, onChanged }) {
  const { toast, confirm } = useUI();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(null); // { id, name }
  const [busy, setBusy] = useState(false);

  async function add(e) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const c = await api('/categories', { method: 'POST', body: { name: name.trim() } });
      toast(`Category "${c.name}" added.`, 'success');
      setName('');
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function rename() {
    if (!editing?.name.trim()) return;
    setBusy(true);
    try {
      await api(`/categories/${editing.id}`, { method: 'PUT', body: { name: editing.name.trim() } });
      toast('Category renamed.', 'success');
      setEditing(null);
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(c) {
    const ok = await confirm({
      title: `Delete "${c.name}"?`,
      message: c.product_count
        ? `${int(c.product_count)} product(s) use this category. They will become uncategorised.`
        : 'This category is not used by any product.',
      confirmText: 'Delete category',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/categories/${c.id}`, { method: 'DELETE' });
      toast(`Category "${c.name}" deleted.`, 'info');
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <Modal title="Product categories" onClose={onClose} footer={<button className="btn" onClick={onClose}>Done</button>}>
      <form className="row mb-2" onSubmit={add}>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="New category name" maxLength={60} aria-label="New category name" />
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>Add</button>
      </form>

      {categories.length === 0 ? (
        <EmptyState icon="🏷" title="No categories yet" message="Group products into categories to filter and report on them." />
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th className="num">Products</th><th /></tr></thead>
            <tbody>
              {categories.map(c => (
                <tr key={c.id}>
                  <td>
                    {editing?.id === c.id ? (
                      <input
                        value={editing.name}
                        onChange={e => setEditing({ ...editing, name: e.target.value })}
                        onKeyDown={e => {
                          if (e.key === 'Enter') { e.preventDefault(); rename(); }
                          if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); }
                        }}
                        maxLength={60} autoFocus aria-label="Category name"
                      />
                    ) : c.name}
                  </td>
                  <td className="num">{int(c.product_count)}</td>
                  <td className="actions">
                    {editing?.id === c.id ? (
                      <>
                        <button className="btn btn-sm btn-primary" onClick={rename} disabled={busy}>Save</button>
                        <button className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button className="btn btn-sm" onClick={() => setEditing({ id: c.id, name: c.name })}>Rename</button>
                        <button className="btn btn-sm btn-danger" onClick={() => remove(c)}>Delete</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
