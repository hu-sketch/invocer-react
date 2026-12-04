import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, Card, SearchInput, InvoiceStatusBadge, AsyncBlock, EmptyState, Pagination, Tabs, StatCard } from '../../components/ui/index.jsx';
import { useApi, useDebounced } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { money, int, fmtDateTime, ymd } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';

const LIMIT = 25;
const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'outstanding', label: 'Outstanding' },
  { value: 'paid', label: 'Paid' },
  { value: 'partial', label: 'Partial' },
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'void', label: 'Void' },
];

export default function InvoicesPage() {
  const navigate = useNavigate();
  const { toast } = useUI();
  const [params, setParams] = useSearchParams();

  const [status, setStatus] = useState(params.get('status') || '');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [mine, setMine] = useState(false);
  const [offset, setOffset] = useState(0);
  const [exporting, setExporting] = useState(false);
  const debouncedQ = useDebounced(q, 300);

  const filters = { status, q: debouncedQ.trim(), from, to, mine: mine ? '1' : '' };
  const { data, loading, error, reload } = useApi('/invoices', { ...filters, limit: LIMIT, offset });

  // Back to page 1 whenever filters change.
  useEffect(() => { setOffset(0); }, [status, debouncedQ, from, to, mine]);

  function changeStatus(s) {
    setStatus(s);
    const next = new URLSearchParams(params);
    if (s) next.set('status', s); else next.delete('status');
    setParams(next, { replace: true });
  }

  const hasFilters = !!(q || from || to || mine);
  function clearFilters() { setQ(''); setFrom(''); setTo(''); setMine(false); }

  async function exportCSV() {
    setExporting(true);
    try {
      const res = await api('/invoices', { query: { ...filters, limit: 500, offset: 0 } });
      if (!res.rows.length) { toast('No invoices to export.', 'info'); return; }
      downloadCSV(`invoices-${ymd()}.csv`, [
        { key: 'number', label: 'Invoice' },
        { key: 'created_at', label: 'Date', value: r => fmtDateTime(r.created_at) },
        { key: 'customer_name', label: 'Customer' },
        { key: 'status', label: 'Status' },
        { key: 'item_count', label: 'Items' },
        { key: 'subtotal', label: 'Subtotal' },
        { key: 'discount', label: 'Discount' },
        { key: 'tax_total', label: 'GST' },
        { key: 'total', label: 'Total' },
        { key: 'amount_paid', label: 'Paid' },
        { key: 'balance', label: 'Balance', value: r => (r.status === 'void' ? 0 : (r.total - r.amount_paid).toFixed(2)) },
        { key: 'created_by_name', label: 'Billed by' },
      ], res.rows);
      if (res.total > res.rows.length) toast(`Exported the latest ${res.rows.length} of ${res.total} invoices.`, 'info');
      else toast(`Exported ${res.rows.length} invoices.`, 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setExporting(false);
    }
  }

  const rows = data?.rows || [];

  return (
    <>
      <PageHeader
        title="Invoices"
        subtitle="Every sale, its payment status and balance due."
        actions={<>
          <button className="btn" onClick={exportCSV} disabled={exporting || !data?.total}>
            {exporting ? 'Exporting…' : '⇩ Export CSV'}
          </button>
          <Link to="/app/sales/new" className="btn btn-primary">＋ New invoice</Link>
        </>}
      />

      <div className="grid-3 mb-2">
        <StatCard label="Invoices" value={data ? int(data.total) : '—'} hint={status ? `Filtered: ${STATUS_TABS.find(t => t.value === status)?.label}` : 'Matching filters'} />
        <StatCard label="Billed" value={data ? money(data.sum_total) : '—'} accent="green" hint="Excludes void invoices" />
        <StatCard label="Outstanding" value={data ? money(data.sum_outstanding) : '—'} accent={data?.sum_outstanding > 0 ? 'red' : 'green'} hint="Unpaid + partial balances" />
      </div>

      <Card flush>
        <div style={{ padding: '14px 18px 0' }}>
          <Tabs tabs={STATUS_TABS} value={status} onChange={changeStatus} />
          <div className="toolbar">
            <SearchInput value={q} onChange={setQ} placeholder="Invoice no. or customer…" className="grow" />
            <label>From <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
            <label>To <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
            <label className="checkbox-row" style={{ color: 'var(--text)' }}>
              <input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} /> Only mine
            </label>
            {hasFilters && <button className="btn btn-ghost btn-sm" onClick={clearFilters}>Clear</button>}
          </div>
        </div>

        <AsyncBlock loading={loading && !data} error={error} onRetry={reload}>
          {!rows.length ? (
            <EmptyState
              icon="🧾"
              title={hasFilters || status ? 'No matching invoices' : 'No invoices yet'}
              message={hasFilters || status ? 'Try changing the filters.' : 'Create your first invoice to see it here.'}
              action={!hasFilters && !status && <Link to="/app/sales/new" className="btn btn-primary">＋ New invoice</Link>}
            />
          ) : (
            <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
              <table>
                <thead>
                  <tr>
                    <th>Invoice</th><th>Date</th><th>Customer</th><th className="center">Items</th>
                    <th className="num">Total</th><th className="num">Balance</th><th>Status</th><th>Billed by</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(inv => {
                    const bal = inv.status === 'void' ? 0 : inv.total - inv.amount_paid;
                    return (
                      <tr key={inv.id} className={`clickable${inv.status === 'void' ? ' dimmed' : ''}`}
                        onClick={() => navigate(`/app/sales/invoices/${inv.id}`)}
                        tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') navigate(`/app/sales/invoices/${inv.id}`); }}>
                        <td className="mono strong">{inv.number}</td>
                        <td className="nowrap small">{fmtDateTime(inv.created_at)}</td>
                        <td>
                          <div className="cell-title">{inv.customer_name}</div>
                          {inv.customer_phone && <div className="cell-sub">{inv.customer_phone}</div>}
                        </td>
                        <td className="center">{inv.item_count}</td>
                        <td className="num strong">{money(inv.total)}</td>
                        <td className={`num${bal > 0.005 ? ' text-danger strong' : ' muted'}`}>{bal > 0.005 ? money(bal) : '—'}</td>
                        <td><InvoiceStatusBadge status={inv.status} /></td>
                        <td className="small muted">{inv.created_by_name || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AsyncBlock>
        {data && <Pagination total={data.total} limit={LIMIT} offset={offset} onChange={setOffset} />}
      </Card>
    </>
  );
}
