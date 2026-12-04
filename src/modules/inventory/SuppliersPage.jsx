import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Card, SearchInput, AsyncBlock, EmptyState } from '../../components/ui/index.jsx';
import { useApi, useDebounced } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { money, int, ymd } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';
import SupplierFormModal from './SupplierFormModal.jsx';

export default function SuppliersPage() {
  const { toast, confirm } = useUI();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const q = useDebounced(search.trim());
  const suppliers = useApi('/suppliers', { q });
  const rows = suppliers.data || [];

  async function handleDelete(s) {
    const ok = await confirm({
      title: `Delete "${s.name}"?`,
      message: 'This permanently removes the supplier. Suppliers with purchase orders cannot be deleted.',
      confirmText: 'Delete supplier',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/suppliers/${s.id}`, { method: 'DELETE' });
      toast(`Supplier "${s.name}" deleted.`, 'info');
      suppliers.reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function exportCSV() {
    downloadCSV(`suppliers-${ymd()}.csv`, [
      { key: 'name', label: 'Supplier' },
      { key: 'contact_person', label: 'Contact person' },
      { key: 'phone', label: 'Phone' },
      { key: 'email', label: 'Email' },
      { key: 'gstin', label: 'GSTIN' },
      { key: 'address', label: 'Address' },
      { key: 'po_count', label: 'Purchase orders' },
      { key: 'total_purchased', label: 'Total purchased' },
    ], rows);
  }

  return (
    <>
      <PageHeader
        title="Suppliers"
        subtitle="Vendors you buy stock from."
        actions={<>
          <button className="btn" onClick={exportCSV} disabled={!rows.length}>⇩ Export CSV</button>
          <button className="btn btn-primary" onClick={() => setEditing(null)}>＋ Add supplier</button>
        </>}
      />

      <Card flush>
        <div className="toolbar" style={{ padding: '14px 14px 0' }}>
          <SearchInput value={search} onChange={setSearch} placeholder="Search name, contact or phone…" className="grow" />
        </div>
        <AsyncBlock loading={suppliers.loading && !suppliers.data} error={suppliers.error} onRetry={suppliers.reload}>
          {rows.length === 0 ? (
            q ? (
              <EmptyState icon="🔍" title="No matching suppliers" message="Try a different search." />
            ) : (
              <EmptyState icon="🏭" title="No suppliers yet" message="Add the vendors you buy from so you can raise purchase orders."
                action={<button className="btn btn-primary" onClick={() => setEditing(null)}>＋ Add supplier</button>} />
            )
          ) : (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table>
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>GSTIN</th>
                    <th className="num">POs</th>
                    <th className="num">Total purchased</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(s => (
                    <tr key={s.id}>
                      <td>
                        <div className="cell-title">{s.name}</div>
                        {s.contact_person && <div className="cell-sub">{s.contact_person}</div>}
                      </td>
                      <td className="nowrap">{s.phone ? <a href={`tel:${s.phone}`}>{s.phone}</a> : <span className="muted">—</span>}</td>
                      <td>{s.email ? <a href={`mailto:${s.email}`}>{s.email}</a> : <span className="muted">—</span>}</td>
                      <td className="mono small">{s.gstin || <span className="muted">—</span>}</td>
                      <td className="num">
                        {s.po_count > 0
                          ? <Link to={`/app/inventory/purchase-orders?supplier_id=${s.id}`}>{int(s.po_count)}</Link>
                          : <span className="muted">0</span>}
                      </td>
                      <td className="num">{money(s.total_purchased)}</td>
                      <td className="actions">
                        <button className="btn btn-sm" onClick={() => setEditing(s)}>Edit</button>
                        <button className="btn btn-sm btn-danger" onClick={() => handleDelete(s)} disabled={s.po_count > 0}
                          title={s.po_count > 0 ? 'Suppliers with purchase orders cannot be deleted' : undefined}>Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AsyncBlock>
      </Card>

      {editing !== undefined && (
        <SupplierFormModal supplier={editing} onClose={() => setEditing(undefined)} onSaved={() => suppliers.reload()} />
      )}
    </>
  );
}
