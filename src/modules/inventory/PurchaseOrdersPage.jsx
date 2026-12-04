import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, Card, Tabs, POStatusBadge, AsyncBlock, EmptyState, StatCard } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { money, int, fmtDate, ymd } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';
import NewPurchaseOrderModal from './NewPurchaseOrderModal.jsx';

const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'ordered', label: 'Ordered' },
  { value: 'received', label: 'Received' },
  { value: 'cancelled', label: 'Cancelled' },
];

export default function PurchaseOrdersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('');
  const supplierId = params.get('supplier_id') || '';
  // ?new=1&product_id=1,2 opens the create modal prefilled (used by the stock report).
  const [creating, setCreating] = useState(params.get('new') === '1');
  const prefillProducts = (params.get('product_id') || '').split(',').filter(Boolean);

  const pos = useApi('/purchase-orders', { supplier_id: supplierId });
  const suppliers = useApi('/suppliers');
  const all = pos.data || [];
  const rows = status ? all.filter(p => p.status === status) : all;
  const supplierName = suppliers.data?.find(s => String(s.id) === supplierId)?.name;

  const counts = useMemo(() => {
    const c = { '': all.length, ordered: 0, received: 0, cancelled: 0 };
    for (const p of all) c[p.status]++;
    return c;
  }, [all]);
  const openValue = all.filter(p => p.status === 'ordered').reduce((s, p) => s + p.total, 0);
  const receivedValue = all.filter(p => p.status === 'received').reduce((s, p) => s + p.total, 0);

  function closeCreate() {
    setCreating(false);
    if (params.has('new') || params.has('product_id')) {
      const next = new URLSearchParams(params);
      next.delete('new');
      next.delete('product_id');
      setParams(next, { replace: true });
    }
  }

  function exportCSV() {
    downloadCSV(`purchase-orders-${ymd()}.csv`, [
      { key: 'number', label: 'PO number' },
      { key: 'supplier_name', label: 'Supplier' },
      { key: 'status', label: 'Status' },
      { key: 'item_count', label: 'Items' },
      { key: 'total', label: 'Total' },
      { key: 'created_at', label: 'Created', value: r => fmtDate(r.created_at) },
      { key: 'created_by_name', label: 'Created by', value: r => r.created_by_name || '' },
      { key: 'received_at', label: 'Received', value: r => (r.received_at ? fmtDate(r.received_at) : '') },
    ], rows);
  }

  return (
    <>
      <PageHeader
        title="Purchase Orders"
        subtitle={supplierName ? `Orders placed with ${supplierName}` : 'Order stock from suppliers. Receiving an order adds it to stock.'}
        actions={<>
          {supplierId && (
            <button className="btn btn-ghost" onClick={() => { const n = new URLSearchParams(params); n.delete('supplier_id'); setParams(n); }}>
              ✕ All suppliers
            </button>
          )}
          <button className="btn" onClick={exportCSV} disabled={!rows.length}>⇩ Export CSV</button>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>＋ New purchase order</button>
        </>}
      />

      <div className="grid-3 mb-2">
        <StatCard label="Open orders" value={int(counts.ordered)} hint="Awaiting delivery" accent="blue" />
        <StatCard label="Open order value" value={money(openValue)} accent="amber" />
        <StatCard label="Received value" value={money(receivedValue)} hint={supplierName ? `From ${supplierName}` : 'All time'} accent="green" />
      </div>

      <Card flush>
        <div style={{ padding: '6px 14px 0' }}>
          <Tabs tabs={STATUS_TABS.map(t => ({ ...t, count: counts[t.value] }))} value={status} onChange={setStatus} />
        </div>
        <AsyncBlock loading={pos.loading && !pos.data} error={pos.error} onRetry={pos.reload}>
          {rows.length === 0 ? (
            all.length === 0 ? (
              <EmptyState icon="🚚" title="No purchase orders yet" message="Raise a purchase order to restock products from a supplier."
                action={<button className="btn btn-primary" onClick={() => setCreating(true)}>＋ New purchase order</button>} />
            ) : (
              <EmptyState icon="📭" title={`No ${status} orders`} />
            )
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>PO number</th>
                    <th>Supplier</th>
                    <th className="num">Items</th>
                    <th className="num">Total</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>By</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(po => (
                    <tr key={po.id} className="clickable" tabIndex={0}
                      onClick={() => navigate(`/app/inventory/purchase-orders/${po.id}`)}
                      onKeyDown={e => { if (e.key === 'Enter') navigate(`/app/inventory/purchase-orders/${po.id}`); }}>
                      <td className="mono strong">{po.number}</td>
                      <td>{po.supplier_name}</td>
                      <td className="num">{int(po.item_count)}</td>
                      <td className="num">{money(po.total)}</td>
                      <td><POStatusBadge status={po.status} /></td>
                      <td className="nowrap small">
                        {fmtDate(po.created_at)}
                        {po.received_at && <div className="cell-sub">Received {fmtDate(po.received_at)}</div>}
                      </td>
                      <td className="small">{po.created_by_name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AsyncBlock>
      </Card>

      {creating && (
        <NewPurchaseOrderModal
          initialProductIds={prefillProducts}
          initialSupplierId={supplierId}
          onClose={closeCreate}
          onCreated={(po) => navigate(`/app/inventory/purchase-orders/${po.id}`)}
        />
      )}
    </>
  );
}
