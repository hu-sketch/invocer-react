import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader, Card, SearchInput, AsyncBlock, EmptyState, StatCard } from '../../components/ui/index.jsx';
import { useApi, useDebounced } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { money, int, ymd } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';
import CustomerFormModal from './CustomerFormModal.jsx';

export default function CustomersPage() {
  const navigate = useNavigate();
  const { toast, confirm } = useUI();
  const { hasRole } = useAuth();
  const isAdmin = hasRole('admin');

  const [q, setQ] = useState('');
  const debouncedQ = useDebounced(q, 250);
  const { data, loading, error, reload } = useApi('/customers', { q: debouncedQ.trim() });
  const [editing, setEditing] = useState(null); // null | {} (new) | customer

  const rows = data || [];
  const totalOutstanding = rows.reduce((s, c) => s + (c.outstanding || 0), 0);
  const withDues = rows.filter(c => c.outstanding > 0.005).length;

  async function remove(c) {
    const ok = await confirm({
      title: `Delete ${c.name}?`,
      message: 'This permanently removes the customer. Customers with invoices cannot be deleted.',
      confirmText: 'Delete', danger: true,
    });
    if (!ok) return;
    try {
      await api(`/customers/${c.id}`, { method: 'DELETE' });
      toast(`${c.name} deleted.`, 'success');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function exportCSV() {
    downloadCSV(`customers-${ymd()}.csv`, [
      { key: 'name', label: 'Name' },
      { key: 'phone', label: 'Phone' },
      { key: 'email', label: 'Email' },
      { key: 'gstin', label: 'GSTIN' },
      { key: 'address', label: 'Address' },
      { key: 'invoice_count', label: 'Invoices' },
      { key: 'total_billed', label: 'Total billed' },
      { key: 'outstanding', label: 'Outstanding' },
    ], rows);
  }

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Your customer directory with billing history and dues."
        actions={<>
          <button className="btn" onClick={exportCSV} disabled={!rows.length}>⇩ Export CSV</button>
          <button className="btn btn-primary" onClick={() => setEditing({})}>＋ Add customer</button>
        </>}
      />

      <div className="grid-3 mb-2">
        <StatCard label="Customers" value={data ? int(rows.length) : '—'} hint={debouncedQ ? 'Matching search' : 'In directory'} />
        <StatCard label="With dues" value={data ? int(withDues) : '—'} accent={withDues ? 'amber' : 'green'} hint="Unpaid or partially paid invoices" />
        <StatCard label="Total outstanding" value={data ? money(totalOutstanding) : '—'} accent={totalOutstanding > 0 ? 'red' : 'green'} />
      </div>

      <Card flush>
        <div style={{ padding: '14px 18px 0' }}>
          <div className="toolbar">
            <SearchInput value={q} onChange={setQ} placeholder="Search name, phone or email…" className="grow" />
          </div>
        </div>
        <AsyncBlock loading={loading && !data} error={error} onRetry={reload}>
          {!rows.length ? (
            <EmptyState icon="👥"
              title={debouncedQ ? 'No matching customers' : 'No customers yet'}
              message={debouncedQ ? 'Try another search.' : 'Save regular customers to track their purchases and dues.'}
              action={!debouncedQ && <button className="btn btn-primary" onClick={() => setEditing({})}>＋ Add customer</button>} />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Customer</th><th>Contact</th><th className="center">Invoices</th>
                    <th className="num">Total billed</th><th className="num">Outstanding</th><th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(c => (
                    <tr key={c.id} className="clickable" onClick={() => navigate(`/app/sales/customers/${c.id}`)}
                      tabIndex={0} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) navigate(`/app/sales/customers/${c.id}`); }}>
                      <td>
                        <div className="cell-title">{c.name}</div>
                        {c.gstin && <div className="cell-sub mono">GSTIN {c.gstin}</div>}
                      </td>
                      <td className="small">
                        <div>{c.phone || <span className="muted">—</span>}</div>
                        {c.email && <div className="muted">{c.email}</div>}
                      </td>
                      <td className="center">{c.invoice_count}</td>
                      <td className="num">{money(c.total_billed)}</td>
                      <td className={`num${c.outstanding > 0.005 ? ' text-danger strong' : ' muted'}`}>
                        {c.outstanding > 0.005 ? money(c.outstanding) : '—'}
                      </td>
                      <td className="actions" onClick={e => e.stopPropagation()}>
                        <button className="btn btn-sm" onClick={() => setEditing(c)}>Edit</button>
                        {isAdmin && (
                          <button className="btn btn-sm btn-danger" onClick={() => remove(c)}
                            disabled={c.invoice_count > 0} title={c.invoice_count > 0 ? 'Customers with invoices cannot be deleted' : 'Delete customer'}>
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AsyncBlock>
      </Card>

      {editing && (
        <CustomerFormModal
          customer={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); reload(); }}
        />
      )}
    </>
  );
}
