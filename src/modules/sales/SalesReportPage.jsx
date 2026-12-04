import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader, Card, StatCard, BarChart, HBarList, AsyncBlock, EmptyState, InvoiceStatusBadge } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useUI } from '../../context/UIContext.jsx';
import { money, int, fmtDate, fmtDateTime, ymd, daysAgo, titleCase } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';

const PRESETS = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'month', label: 'This month' },
  { value: 'custom', label: 'Custom' },
];

function presetRange(p) {
  const today = ymd();
  switch (p) {
    case 'today': return { from: today, to: today };
    case '7d':    return { from: daysAgo(6), to: today };
    case 'month': return { from: `${today.slice(0, 8)}01`, to: today };
    default:      return { from: daysAgo(29), to: today };
  }
}

const METHOD_LABELS = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer', other: 'Other' };
const METHOD_COLORS = { cash: '#16a34a', upi: '#9333ea', card: '#2563eb', bank: '#0891b2', other: '#64748b' };

const shortDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });

export default function SalesReportPage() {
  const navigate = useNavigate();
  const { hasRole } = useAuth();
  const { toast } = useUI();
  const isAdmin = hasRole('admin');

  const [preset, setPreset] = useState('30d');
  const [range, setRange] = useState(() => presetRange('30d'));
  const [userId, setUserId] = useState('');

  const { data: users } = useApi(isAdmin ? '/users' : null);
  const { data, loading, error, reload } = useApi('/reports/sales', { from: range.from, to: range.to, user_id: userId });

  function choosePreset(p) {
    setPreset(p);
    if (p !== 'custom') setRange(presetRange(p));
  }
  function setCustom(k, v) {
    setPreset('custom');
    setRange(r => ({ ...r, [k]: v }));
  }

  const chart = useMemo(() => (data?.daily || []).map(d => ({
    label: fmtDate(d.date), short: shortDay(d.date), value: d.revenue,
  })), [data]);

  const s = data?.summary;
  const selectedUser = users?.find(u => String(u.id) === String(userId));

  function exportCSV() {
    if (!data?.invoices.length) { toast('No invoices in this period.', 'info'); return; }
    downloadCSV(`sales-${data.from}-to-${data.to}${selectedUser ? `-${selectedUser.username}` : ''}.csv`, [
      { key: 'number', label: 'Invoice' },
      { key: 'created_at', label: 'Date', value: r => fmtDateTime(r.created_at) },
      { key: 'customer_name', label: 'Customer' },
      { key: 'status', label: 'Status' },
      { key: 'subtotal', label: 'Subtotal' },
      { key: 'discount', label: 'Discount' },
      { key: 'tax_total', label: 'GST' },
      { key: 'total', label: 'Total' },
      { key: 'amount_paid', label: 'Paid' },
      { key: 'balance', label: 'Balance', value: r => (r.total - r.amount_paid).toFixed(2) },
      { key: 'created_by_name', label: 'Billed by' },
    ], data.invoices);
    toast(`Exported ${data.invoices.length} invoices.`, 'success');
  }

  return (
    <>
      <PageHeader
        title="Sales report"
        subtitle={data ? `${fmtDate(data.from)} – ${fmtDate(data.to)}${selectedUser ? ` · ${selectedUser.name}` : ''}` : 'Revenue, collections and best sellers'}
        actions={<button className="btn" onClick={exportCSV} disabled={!data?.invoices.length}>⇩ Export CSV</button>}
      />

      {!isAdmin && (
        <div className="alert alert-info">These figures cover only the invoices you created.</div>
      )}

      <Card className="mb-2">
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <div className="row" style={{ flexWrap: 'wrap', gap: 4 }} role="group" aria-label="Date range presets">
            {PRESETS.map(p => (
              <button key={p.value} className={`btn btn-sm${preset === p.value ? ' btn-primary' : ''}`}
                onClick={() => choosePreset(p.value)} aria-pressed={preset === p.value}>{p.label}</button>
            ))}
          </div>
          <label>From <input type="date" value={range.from} max={range.to} onChange={e => e.target.value && setCustom('from', e.target.value)} /></label>
          <label>To <input type="date" value={range.to} min={range.from} max={ymd()} onChange={e => e.target.value && setCustom('to', e.target.value)} /></label>
          {isAdmin && (
            <label>Salesperson
              <select value={userId} onChange={e => setUserId(e.target.value)} style={{ width: 'auto' }}>
                <option value="">Everyone</option>
                {(users || []).filter(u => u.role !== 'inventory').map(u => (
                  <option key={u.id} value={u.id}>{u.name || u.username}{u.active ? '' : ' (inactive)'}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </Card>

      <AsyncBlock loading={loading && !data} error={error} onRetry={reload}>
        {data && (
          <div className="stack" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
            <div className="grid-4">
              <StatCard label="Revenue" value={money(s.revenue)} accent="blue" hint={`${int(s.invoices)} invoice${s.invoices === 1 ? '' : 's'}`} />
              <StatCard label="Average sale" value={money(s.average)} accent="purple" hint="Per invoice" />
              <StatCard label="Collected" value={money(s.collected)} accent="green"
                hint={s.revenue ? `${Math.round((s.collected / s.revenue) * 100)}% of revenue` : undefined} />
              <StatCard label="Outstanding" value={money(s.outstanding)} accent={s.outstanding > 0.005 ? 'red' : 'green'} hint="From this period's invoices" />
            </div>
            <div className="grid-3">
              <StatCard label="Invoices" value={int(s.invoices)} accent="blue" hint="Excluding void" />
              <StatCard label="GST collected" value={money(s.tax)} accent="amber" />
              <StatCard label="Discounts given" value={money(s.discount)} accent="amber" />
            </div>

            <Card title="Daily revenue" subtitle="Hover a bar for the exact amount">
              {s.invoices ? <BarChart data={chart} height={220} /> : <EmptyState icon="📊" message="No sales in this period." />}
            </Card>

            <div className="grid-2">
              <Card title="Top products" subtitle="By quantity sold">
                <HBarList
                  items={data.top_products.map(p => ({ label: p.name, value: p.qty, display: `${int(p.qty)} · ${money(p.revenue)}` }))}
                  empty="No products sold in this period." />
              </Card>
              <Card title="Payment methods" subtitle="Payments on this period's invoices">
                <HBarList
                  items={data.by_method.map(m => ({
                    label: `${METHOD_LABELS[m.method] || titleCase(m.method)} (${m.count})`,
                    value: m.amount, display: money(m.amount), color: METHOD_COLORS[m.method],
                  }))}
                  empty="No payments recorded in this period." />
              </Card>
            </div>

            {isAdmin && !userId && data.by_user.length > 0 && (
              <Card title="By salesperson" flush>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Salesperson</th><th className="center">Invoices</th><th className="num">Revenue</th><th className="num">Share</th><th /></tr></thead>
                    <tbody>
                      {data.by_user.map(u => (
                        <tr key={u.user_id}>
                          <td><div className="cell-title">{u.name || u.username}</div><div className="cell-sub">@{u.username}</div></td>
                          <td className="center">{u.invoices}</td>
                          <td className="num strong">{money(u.revenue)}</td>
                          <td className="num">{s.revenue ? `${((u.revenue / s.revenue) * 100).toFixed(1)}%` : '—'}</td>
                          <td className="actions"><button className="btn btn-sm" onClick={() => setUserId(String(u.user_id))}>Drill down</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            <Card title="Invoices in this period" subtitle={`${int(data.invoices.length)} total`} flush={data.invoices.length > 0}>
              {!data.invoices.length ? (
                <EmptyState icon="🧾" message="No invoices in this period." />
              ) : (
                <div className="table-wrap table-scroll">
                  <table>
                    <thead>
                      <tr><th>Invoice</th><th>Date</th><th>Customer</th><th className="num">Total</th><th className="num">Paid</th><th>Status</th>{isAdmin && <th>Billed by</th>}</tr>
                    </thead>
                    <tbody>
                      {data.invoices.map(inv => (
                        <tr key={inv.id} className="clickable" onClick={() => navigate(`/app/sales/invoices/${inv.id}`)}>
                          <td className="mono strong">{inv.number}</td>
                          <td className="small nowrap">{fmtDateTime(inv.created_at)}</td>
                          <td>{inv.customer_name}</td>
                          <td className="num">{money(inv.total)}</td>
                          <td className="num">{money(inv.amount_paid)}</td>
                          <td><InvoiceStatusBadge status={inv.status} /></td>
                          {isAdmin && <td className="small muted">{inv.created_by_name || '—'}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}
      </AsyncBlock>
    </>
  );
}
