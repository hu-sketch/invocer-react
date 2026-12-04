import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Modal, Field, InvoiceStatusBadge, Loading, ErrorState, EmptyState, Badge } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { money, fmtDateTime, titleCase } from '../../lib/format.js';
import { taxBreakdown, round2 } from '../../lib/invoiceMath.js';
import { createInvoicePDF } from '../../lib/pdf.js';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
];
const methodLabel = (m) => METHODS.find(x => x.value === m)?.label || titleCase(m);

export default function InvoiceDetailPage() {
  const { id } = useParams();
  const { toast } = useUI();
  const { settings, hasRole } = useAuth();
  const { data: inv, loading, error, reload, setData } = useApi(`/invoices/${id}`);
  const [showPay, setShowPay] = useState(false);
  const [showVoid, setShowVoid] = useState(false);

  if (error?.status === 404) {
    return (
      <EmptyState icon="🔎" title="Invoice not found"
        message="It may have been removed, or the link is wrong."
        action={<Link to="/app/sales/invoices" className="btn btn-primary">Back to invoices</Link>} />
    );
  }
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !inv) return <Loading />;
  if (!inv) return null;

  const isVoid = inv.status === 'void';
  const canPay = !isVoid && inv.balance > 0.005;
  const gst = taxBreakdown(inv.items, inv.subtotal, inv.discount).filter(t => t.tax > 0);

  function downloadPDF() {
    try {
      createInvoicePDF(inv, settings);
      toast(`${inv.number}.pdf downloaded.`, 'success');
    } catch (e) {
      toast(`Could not create PDF: ${e.message}`, 'error');
    }
  }

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: 'Sales' }, { label: 'Invoices', to: '/app/sales/invoices' }, { label: inv.number }]}
        title={<span className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span className="mono">{inv.number}</span> <InvoiceStatusBadge status={inv.status} />
        </span>}
        subtitle={`Created ${fmtDateTime(inv.created_at)}${inv.created_by_name ? ` by ${inv.created_by_name}` : ''}`}
        actions={<div className="page-actions no-print">
          <button className="btn" onClick={() => window.print()}>⎙ Print</button>
          <button className="btn" onClick={downloadPDF}>⇩ PDF</button>
          {canPay && <button className="btn btn-success" onClick={() => setShowPay(true)}>Record payment</button>}
          {hasRole('admin') && !isVoid && <button className="btn btn-danger" onClick={() => setShowVoid(true)}>Void</button>}
        </div>}
      />

      {isVoid && (
        <div className="alert alert-warning" role="status">
          <strong>This invoice is void.</strong> Voided {fmtDateTime(inv.voided_at)}{inv.voided_by_name ? ` by ${inv.voided_by_name}` : ''}.
          {inv.void_reason && <> Reason: “{inv.void_reason}”.</>} Stock for its items was returned to inventory.
          {inv.amount_paid > 0 && <> {money(inv.amount_paid)} was collected; settle any refund outside the app.</>}
        </div>
      )}

      <div className="grid-main-side">
        <div className="stack">
          <Card title="Items" flush>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>#</th><th>Item</th><th className="center">Qty</th><th className="num">Rate</th><th className="center">GST</th><th className="num">Amount</th></tr>
                </thead>
                <tbody>
                  {inv.items.map((it, i) => (
                    <tr key={it.id}>
                      <td className="muted small">{i + 1}</td>
                      <td>
                        <div className="cell-title">{it.name}</div>
                        {it.sku && <div className="cell-sub mono">{it.sku}</div>}
                      </td>
                      <td className="center">{it.qty}</td>
                      <td className="num">{money(it.price)}</td>
                      <td className="center small">{it.tax_rate}%</td>
                      <td className="num strong">{money(it.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Payments" subtitle={inv.payments.length ? `${inv.payments.length} recorded` : undefined}
            actions={canPay && <button className="btn btn-sm no-print" onClick={() => setShowPay(true)}>+ Add</button>} flush={inv.payments.length > 0}>
            {!inv.payments.length ? (
              <p className="small muted">No payments recorded yet{canPay ? ' — this is a credit sale.' : '.'}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th>Received by</th><th className="num">Amount</th></tr></thead>
                  <tbody>
                    {inv.payments.map(p => (
                      <tr key={p.id}>
                        <td className="small nowrap">{fmtDateTime(p.created_at)}</td>
                        <td><Badge color="blue">{methodLabel(p.method)}</Badge></td>
                        <td className="small mono">{p.reference || '—'}</td>
                        <td className="small muted">{p.received_by_name || '—'}</td>
                        <td className="num strong">{money(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {inv.notes && (
            <Card title="Notes"><p className="small" style={{ whiteSpace: 'pre-wrap' }}>{inv.notes}</p></Card>
          )}
        </div>

        <div className="stack">
          <Card title="Bill to">
            <div className="strong">{inv.customer_name}</div>
            {inv.customer_id ? (
              <div className="small muted" style={{ lineHeight: 1.7 }}>
                {inv.customer_phone && <div>{inv.customer_phone}</div>}
                {inv.customer_email && <div>{inv.customer_email}</div>}
                {inv.customer_gstin && <div className="mono">GSTIN {inv.customer_gstin}</div>}
                {inv.customer_address && <div style={{ whiteSpace: 'pre-wrap' }}>{inv.customer_address}</div>}
                <Link to={`/app/sales/customers/${inv.customer_id}`} className="small no-print">View customer →</Link>
              </div>
            ) : (
              <div className="small muted">Walk-in customer</div>
            )}
          </Card>

          <Card title="Totals">
            <div className="totals">
              <div className="row-between"><span className="muted">Subtotal</span><span>{money(inv.subtotal)}</span></div>
              {inv.discount > 0 && <div className="row-between"><span className="muted">Discount</span><span className="text-success">− {money(inv.discount)}</span></div>}
              {gst.map(t => (
                <div className="row-between" key={t.rate}>
                  <span className="muted">GST @ {t.rate}% <span className="tiny">on {money(t.taxable)}</span></span>
                  <span>{money(t.tax)}</span>
                </div>
              ))}
              <div className="row-between grand"><span>Total</span><span>{money(inv.total)}</span></div>
              <div className="row-between"><span className="muted">Paid</span><span>{money(inv.amount_paid)}</span></div>
              {!isVoid && (
                <div className="row-between strong">
                  <span>Balance due</span>
                  <span className={inv.balance > 0.005 ? 'text-danger' : 'text-success'}>{inv.balance > 0.005 ? money(inv.balance) : 'Nil'}</span>
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>

      {showPay && (
        <PaymentModal inv={inv} onClose={() => setShowPay(false)}
          onSaved={(updated) => { setData(updated); setShowPay(false); }} />
      )}
      {showVoid && (
        <VoidModal inv={inv} onClose={() => setShowVoid(false)}
          onSaved={(updated) => { setData(updated); setShowVoid(false); }} />
      )}
    </>
  );
}

function PaymentModal({ inv, onClose, onSaved }) {
  const { toast } = useUI();
  const [amount, setAmount] = useState(inv.balance.toFixed(2));
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    const amt = round2(Number(amount));
    if (!(amt > 0)) { setError('Enter an amount greater than zero.'); return; }
    if (amt > inv.balance + 0.005) { setError(`Amount cannot exceed the balance due (${money(inv.balance)}).`); return; }
    setSaving(true);
    setError('');
    try {
      const updated = await api(`/invoices/${inv.id}/payments`, { method: 'POST', body: { amount: amt, method, reference: reference.trim() } });
      toast(`Payment of ${money(amt)} recorded.`, 'success');
      onSaved(updated);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Record payment · ${inv.number}`} size="sm" onClose={onClose} as="form" onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-success" disabled={saving}>{saving ? 'Saving…' : 'Record payment'}</button>
      </>}>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <p className="small muted mb-2">Balance due: <strong className="text-danger">{money(inv.balance)}</strong> of {money(inv.total)}</p>
      <Field label="Amount">
        <input type="number" min="0.01" step="0.01" max={inv.balance} value={amount} onChange={e => setAmount(e.target.value)} />
      </Field>
      <Field label="Method">
        <select value={method} onChange={e => setMethod(e.target.value)}>
          {METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Reference" hint="UPI transaction ID, card slip or cheque number (optional)">
        <input value={reference} onChange={e => setReference(e.target.value)} maxLength={80} />
      </Field>
    </Modal>
  );
}

function VoidModal({ inv, onClose, onSaved }) {
  const { toast } = useUI();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!reason.trim()) { setError('Please give a reason. It is recorded in the audit log.'); return; }
    setSaving(true);
    setError('');
    try {
      const updated = await api(`/invoices/${inv.id}/void`, { method: 'POST', body: { reason: reason.trim() } });
      toast(`${inv.number} voided. Stock returned to inventory.`, 'success');
      onSaved(updated);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Void ${inv.number}?`} size="sm" onClose={onClose} as="form" onSubmit={submit}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Keep invoice</button>
        <button type="submit" className="btn btn-danger" disabled={saving}>{saving ? 'Voiding…' : 'Void invoice'}</button>
      </>}>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="alert alert-warning">
        This cannot be undone. All {inv.items.reduce((s, i) => s + i.qty, 0)} unit(s) on this invoice will be returned to stock,
        and it will no longer count towards sales.
        {inv.amount_paid > 0 && <> {money(inv.amount_paid)} has been collected; handle any refund separately.</>}
      </div>
      <Field label="Reason *">
        <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={200}
          placeholder="e.g. Customer cancelled the order" />
      </Field>
    </Modal>
  );
}
