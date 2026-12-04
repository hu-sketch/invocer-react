import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader, Card, StatCard, InvoiceStatusBadge, Loading, ErrorState, EmptyState } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { money, int, fmtDate, fmtDateTime, initials } from '../../lib/format.js';
import CustomerFormModal from './CustomerFormModal.jsx';

export default function CustomerDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: c, loading, error, reload } = useApi(`/customers/${id}`);
  const [editing, setEditing] = useState(false);

  if (error?.status === 404) {
    return (
      <EmptyState icon="🔎" title="Customer not found" message="It may have been deleted."
        action={<Link to="/app/sales/customers" className="btn btn-primary">Back to customers</Link>} />
    );
  }
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !c) return <Loading />;
  if (!c) return null;

  const lastInvoice = c.invoices.find(i => i.status !== 'void');

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: 'Sales' }, { label: 'Customers', to: '/app/sales/customers' }, { label: c.name }]}
        title={c.name}
        subtitle={`Customer since ${fmtDate(c.created_at)}`}
        actions={<>
          <button className="btn" onClick={() => setEditing(true)}>Edit</button>
          <Link to="/app/sales/new" className="btn btn-primary">＋ New invoice</Link>
        </>}
      />

      <div className="grid-4 mb-2">
        <StatCard label="Total billed" value={money(c.total_billed)} accent="blue" />
        <StatCard label="Outstanding" value={money(c.outstanding)} accent={c.outstanding > 0.005 ? 'red' : 'green'}
          hint={c.outstanding > 0.005 ? 'Unpaid + partial invoices' : 'All settled'} />
        <StatCard label="Invoices" value={int(c.invoice_count)} accent="purple" />
        <StatCard label="Last purchase" value={lastInvoice ? fmtDate(lastInvoice.created_at) : '—'} accent="amber"
          hint={lastInvoice ? money(lastInvoice.total) : 'No purchases yet'} />
      </div>

      <div className="grid-main-side">
        <Card title="Invoice history" flush={c.invoices.length > 0}>
          {!c.invoices.length ? (
            <EmptyState icon="🧾" title="No invoices yet" message="Invoices billed to this customer will appear here." />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Invoice</th><th>Date</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {c.invoices.map(inv => {
                    const bal = inv.status === 'void' ? 0 : inv.total - inv.amount_paid;
                    return (
                      <tr key={inv.id} className={`clickable${inv.status === 'void' ? ' dimmed' : ''}`}
                        onClick={() => navigate(`/app/sales/invoices/${inv.id}`)} tabIndex={0}
                        onKeyDown={e => { if (e.key === 'Enter') navigate(`/app/sales/invoices/${inv.id}`); }}>
                        <td className="mono strong">{inv.number}</td>
                        <td className="small nowrap">{fmtDateTime(inv.created_at)}</td>
                        <td className="num">{money(inv.total)}</td>
                        <td className={`num${bal > 0.005 ? ' text-danger strong' : ' muted'}`}>{bal > 0.005 ? money(bal) : '—'}</td>
                        <td><InvoiceStatusBadge status={inv.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Details">
          <div className="row mb-2" style={{ gap: 12 }}>
            <span className="avatar" style={{ width: 44, height: 44, fontSize: 15 }}>{initials(c.name)}</span>
            <div style={{ minWidth: 0 }}>
              <div className="strong truncate">{c.name}</div>
              <div className="tiny muted">ID #{c.id}</div>
            </div>
          </div>
          <dl className="kv">
            <dt>Phone</dt><dd>{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : '—'}</dd>
            <dt>Email</dt><dd>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : '—'}</dd>
            <dt>GSTIN</dt><dd className="mono">{c.gstin || '—'}</dd>
            <dt>Address</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{c.address || '—'}</dd>
          </dl>
        </Card>
      </div>

      {editing && (
        <CustomerFormModal customer={c} onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); reload(); }} />
      )}
    </>
  );
}
