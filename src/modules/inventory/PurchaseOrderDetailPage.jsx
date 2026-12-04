import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, POStatusBadge, AsyncBlock, EmptyState, Modal } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { money, int, fmtDateTime } from '../../lib/format.js';
import { createPurchaseOrderPDF } from '../../lib/pdf.js';

const crumbs = (label) => [{ label: 'Inventory' }, { label: 'Purchase Orders', to: '/app/inventory/purchase-orders' }, { label }];

export default function PurchaseOrderDetailPage() {
  const { id } = useParams();
  const { toast, confirm } = useUI();
  const { settings } = useAuth();
  const po = useApi(`/purchase-orders/${id}`);
  const [receiving, setReceiving] = useState(false);
  const [updateCost, setUpdateCost] = useState(true);
  const [busy, setBusy] = useState(false);

  if (po.error?.status === 404) {
    return (
      <>
        <PageHeader title="Purchase order not found" breadcrumb={crumbs('Not found')} />
        <Card>
          <EmptyState icon="🔎" title="This purchase order doesn't exist" message="It may have been removed, or the link is wrong."
            action={<Link className="btn btn-primary" to="/app/inventory/purchase-orders">Back to purchase orders</Link>} />
        </Card>
      </>
    );
  }

  const d = po.data;

  async function receive() {
    setBusy(true);
    try {
      const updated = await api(`/purchase-orders/${id}/receive`, { method: 'POST', body: { update_cost_price: updateCost } });
      po.setData(updated);
      setReceiving(false);
      toast(`${updated.number} received — stock updated for ${updated.items.length} product(s).`, 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    const ok = await confirm({
      title: `Cancel ${d.number}?`,
      message: 'The order will be marked as cancelled. No stock will be added. This cannot be undone.',
      confirmText: 'Cancel order',
      cancelText: 'Keep order',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const updated = await api(`/purchase-orders/${id}/cancel`, { method: 'POST' });
      po.setData(updated);
      toast(`${updated.number} cancelled.`, 'info');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  function pdf() {
    try { createPurchaseOrderPDF(d, settings); }
    catch (e) { toast(`Couldn't create PDF: ${e.message}`, 'error'); }
  }

  const totalUnits = d ? d.items.reduce((s, i) => s + i.qty, 0) : 0;

  return (
    <AsyncBlock loading={po.loading && !d} error={po.error} onRetry={po.reload}>
      {d && (
        <>
          <PageHeader
            breadcrumb={crumbs(d.number)}
            title={<span className="row" style={{ gap: 12 }}>{d.number} <POStatusBadge status={d.status} /></span>}
            subtitle={`Supplier: ${d.supplier_name}`}
            actions={<>
              <button className="btn" onClick={pdf}>⇩ Download PDF</button>
              {d.status === 'ordered' && <>
                <button className="btn btn-danger" onClick={cancel} disabled={busy}>Cancel order</button>
                <button className="btn btn-success" onClick={() => setReceiving(true)} disabled={busy}>✓ Receive stock</button>
              </>}
            </>}
          />

          {d.status === 'ordered' && (
            <div className="alert alert-info">This order is awaiting delivery. When the goods arrive, click <strong>Receive stock</strong> to add them to inventory.</div>
          )}

          <div className="grid-main-side">
            <Card title="Items" subtitle={`${int(d.items.length)} product(s) · ${int(totalUnits)} units`} flush>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th className="num">Qty</th>
                      <th className="num">Unit cost</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.items.map(it => (
                      <tr key={it.id}>
                        <td>
                          <div className="cell-title">{it.product_name}</div>
                          <div className="cell-sub mono">{it.sku}</div>
                        </td>
                        <td className="num">{int(it.qty)} {it.unit}</td>
                        <td className="num">{money(it.cost_price)}</td>
                        <td className="num">{money(it.qty * it.cost_price)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>Total</td>
                      <td className="num">{money(d.total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>

            <div className="stack">
              <Card title="Details">
                <dl className="kv">
                  <dt>Status</dt><dd><POStatusBadge status={d.status} /></dd>
                  <dt>Supplier</dt><dd><Link to={`/app/inventory/purchase-orders?supplier_id=${d.supplier_id}`}>{d.supplier_name}</Link></dd>
                  <dt>Created</dt><dd>{fmtDateTime(d.created_at)}</dd>
                  <dt>Created by</dt><dd>{d.created_by_name || '—'}</dd>
                  {d.received_at && <><dt>Received</dt><dd>{fmtDateTime(d.received_at)}</dd></>}
                  {d.received_by_name && <><dt>Received by</dt><dd>{d.received_by_name}</dd></>}
                  <dt>Total</dt><dd className="strong">{money(d.total)}</dd>
                </dl>
              </Card>
              {d.notes && (
                <Card title="Notes">
                  <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{d.notes}</p>
                </Card>
              )}
            </div>
          </div>

          {receiving && (
            <Modal
              title={`Receive ${d.number}`}
              onClose={() => setReceiving(false)}
              footer={<>
                <button className="btn" onClick={() => setReceiving(false)}>Cancel</button>
                <button className="btn btn-success" onClick={receive} disabled={busy}>{busy ? 'Receiving…' : 'Confirm receipt'}</button>
              </>}
            >
              <p className="small mb-2">Stock will increase for each product below, and every change is recorded in the stock ledger against <span className="mono">{d.number}</span>.</p>
              <div className="table-wrap mb-2">
                <table>
                  <thead><tr><th>Product</th><th className="num">Adding</th></tr></thead>
                  <tbody>
                    {d.items.map(it => (
                      <tr key={it.id}><td>{it.product_name}</td><td className="num text-success strong">+{int(it.qty)} {it.unit}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <label className="checkbox-row small">
                <input type="checkbox" checked={updateCost} onChange={e => setUpdateCost(e.target.checked)} />
                Update product cost prices to the costs on this order
              </label>
            </Modal>
          )}
        </>
      )}
    </AsyncBlock>
  );
}
