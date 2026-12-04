import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useApi } from '../hooks/useApi.js';
import {
  PageHeader, Card, StatCard, AsyncBlock, BarChart, HBarList, EmptyState,
  InvoiceStatusBadge, MovementTypeBadge, StockBadge, Badge,
} from '../components/ui/index.jsx';
import { money, moneyShort, int, fmtRelative, parseDate, titleCase } from '../lib/format.js';
import { ROLE_LABELS } from '../lib/nav.js';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi('/dashboard');
  const firstName = (user.name || user.username).split(' ')[0];

  const subtitle = {
    admin: "Here's what's happening across sales, stock and your team today.",
    sales: "Here's how your sales are going.",
    inventory: "Here's the state of your stockroom.",
  }[user.role];

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        subtitle={subtitle}
        actions={<button className="btn" onClick={reload} disabled={loading}>↻ Refresh</button>}
      />
      <AsyncBlock loading={loading && !data} error={error} onRetry={reload}>
        {data && (
          <div className="stack">
            {data.sales && <SalesOverview sales={data.sales} mine={user.role === 'sales'} />}
            {data.inventory && <InventoryOverview inv={data.inventory} />}
            {data.admin && <AdminOverview admin={data.admin} />}
          </div>
        )}
      </AsyncBlock>
    </>
  );
}

function SalesOverview({ sales, mine }) {
  const navigate = useNavigate();
  const chart = sales.daily.map(d => {
    const dt = parseDate(d.date);
    return {
      label: dt.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' }),
      short: dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      value: d.revenue,
    };
  });
  const total14 = sales.daily.reduce((s, d) => s + d.revenue, 0);

  return (
    <>
      <div className="grid-4">
        <StatCard accent="blue" label={mine ? 'My sales today' : 'Sales today'} value={money(sales.today.revenue)}
          hint={`${int(sales.today.invoices)} invoice${sales.today.invoices === 1 ? '' : 's'}`} />
        <StatCard accent="green" label="This month" value={money(sales.month.revenue)}
          hint={`${int(sales.month.invoices)} invoices · avg ${money(sales.month.average)}`} />
        <StatCard accent="purple" label="Collected this month" value={money(sales.month.collected)}
          hint={sales.month.revenue ? `${Math.round((sales.month.collected / sales.month.revenue) * 100)}% of billed` : '—'} />
        <StatCard accent="red" label="Outstanding" value={money(sales.outstanding)} hint="Unpaid & part-paid invoices"
          to="/app/sales/invoices?status=outstanding" />
      </div>

      <div className="grid-main-side">
        <Card title="Revenue, last 14 days" subtitle={`${moneyShort(total14)} total`}
          actions={<Link to="/app/sales/reports" className="btn btn-sm">Full report →</Link>}>
          <BarChart data={chart} height={220} />
        </Card>
        <Card title="Top products this month">
          <HBarList
            items={sales.top_products.map(p => ({ label: p.name, value: p.qty, display: `${int(p.qty)} sold` }))}
            empty="No sales this month yet."
          />
        </Card>
      </div>

      <Card title={mine ? 'My recent invoices' : 'Recent invoices'} flush
        actions={<Link to="/app/sales/invoices" className="btn btn-sm">View all</Link>}>
        {sales.recent.length === 0 ? (
          <EmptyState icon="🧾" title="No invoices yet" message="Create your first invoice to see it here."
            action={<Link to="/app/sales/new" className="btn btn-primary">＋ New invoice</Link>} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Invoice</th><th>Customer</th><th>Status</th><th className="num">Total</th><th className="num">When</th></tr></thead>
              <tbody>
                {sales.recent.map(i => (
                  <tr key={i.id} className="clickable" onClick={() => navigate(`/app/sales/invoices/${i.id}`)}>
                    <td className="mono strong">{i.number}</td>
                    <td className="truncate" style={{ maxWidth: 240 }}>{i.customer_name}</td>
                    <td><InvoiceStatusBadge status={i.status} /></td>
                    <td className="num">{money(i.total)}</td>
                    <td className="num muted small">{fmtRelative(i.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function InventoryOverview({ inv }) {
  const s = inv.summary;
  return (
    <>
      <div className="grid-4">
        <StatCard accent="blue" label="Stock value (retail)" value={money(s.value_retail)} hint={`${money(s.value_cost)} at cost`} />
        <StatCard accent="green" label="Units on hand" value={int(s.units)} hint={`${int(s.products)} active products`} />
        <StatCard accent="amber" label="Low / out of stock" value={`${int(s.low_stock)} / ${int(s.out_of_stock)}`}
          hint="Needs reordering" to="/app/inventory/products?stock=attention" />
        <StatCard accent="purple" label="Open purchase orders" value={int(inv.open_pos.c)} hint={`${money(inv.open_pos.v)} on order`}
          to="/app/inventory/purchase-orders" />
      </div>

      <div className="grid-2">
        <Card title="Needs reordering" flush actions={<Link to="/app/inventory/reports" className="btn btn-sm">Stock report</Link>}>
          {inv.low_stock.length === 0 ? (
            <EmptyState icon="✅" title="All stocked up" message="No products are at or below their reorder level." />
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Product</th><th className="num">Reorder at</th><th>Stock</th></tr></thead>
                <tbody>
                  {inv.low_stock.map(p => (
                    <tr key={p.id}>
                      <td><div className="cell-title">{p.name}</div><div className="cell-sub mono">{p.sku}</div></td>
                      <td className="num">{int(p.reorder_level)}</td>
                      <td><StockBadge stock={p.stock} reorder={p.reorder_level} unit={p.unit} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Recent stock movements" flush actions={<Link to="/app/inventory/stock" className="btn btn-sm">Ledger</Link>}>
          {inv.recent_movements.length === 0 ? (
            <EmptyState icon="⇅" message="No stock movements yet." />
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Product</th><th>Type</th><th className="num">Change</th><th className="num">When</th></tr></thead>
                <tbody>
                  {inv.recent_movements.map(m => (
                    <tr key={m.id}>
                      <td><div className="cell-title truncate" style={{ maxWidth: 200 }}>{m.product_name}</div><div className="cell-sub">{m.reference || m.sku}</div></td>
                      <td><MovementTypeBadge type={m.type} /></td>
                      <td className={`num strong ${m.change > 0 ? 'text-success' : 'text-danger'}`}>{m.change > 0 ? '+' : ''}{int(m.change)}</td>
                      <td className="num muted small">{fmtRelative(m.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function AdminOverview({ admin }) {
  const counts = Object.fromEntries(admin.users.map(u => [u.role, u.c]));
  return (
    <div className="grid-main-side">
      <Card title="Recent activity" flush actions={<Link to="/app/admin/audit" className="btn btn-sm">Audit log</Link>}>
        {admin.recent_activity.length === 0 ? <EmptyState message="No activity yet." /> : (
          <div className="table-wrap">
            <table>
              <tbody>
                {admin.recent_activity.map(a => (
                  <tr key={a.id}>
                    <td className="strong">{a.username || 'system'}</td>
                    <td>{titleCase(a.action)}{a.entity && <span className="muted"> · {a.entity}{a.entity_id ? ` #${a.entity_id}` : ''}</span>}</td>
                    <td className="num muted small">{fmtRelative(a.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title="Team" actions={<Link to="/app/admin/users" className="btn btn-sm">Manage</Link>}>
        <div className="stack" style={{ gap: 10 }}>
          {['admin', 'sales', 'inventory'].map(r => (
            <div className="row-between" key={r}>
              <span>{ROLE_LABELS[r]}</span>
              <Badge color={r === 'admin' ? 'purple' : r === 'sales' ? 'blue' : 'amber'}>{int(counts[r] || 0)} active</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
