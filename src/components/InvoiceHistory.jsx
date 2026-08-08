import { useApp } from '../context/AppContext.jsx';
import { fmt, createPDF } from '../utils.js';

export default function InvoiceHistory() {
  const { invoices, deleteInvoice, toast } = useApp();

  async function handleDelete(inv) {
    if (!confirm(`Delete invoice ${inv.ref}?`)) return;
    try {
      await deleteInvoice(inv.id);
      toast(`Invoice ${inv.ref} deleted.`, 'info');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function handlePDF(inv) {
    createPDF(inv);
    toast('PDF downloaded.', 'success');
  }

  return (
    <section className="card">
      <div className="section-header">
        <h2>Saved Invoices</h2>
        <span className="small">View and download previous invoices</span>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Ref</th>
              <th>Customer</th>
              <th className="td-center">Items</th>
              <th className="td-right">Total (₹)</th>
              <th className="td-center">Actions</th>
            </tr>
          </thead>
          <tbody>
            {invoices.length === 0 ? (
              <tr>
                <td colSpan={6} className="empty-state">
                  <p>No saved invoices yet.</p>
                </td>
              </tr>
            ) : invoices.map(inv => (
              <tr key={inv.id}>
                <td style={{ fontSize:13, color:'var(--muted)' }}>{inv.date_display}</td>
                <td className="mono">{inv.ref}</td>
                <td>{inv.customer}</td>
                <td className="td-center mono">{inv.items?.length ?? 0}</td>
                <td className="td-right mono">₹{fmt(inv.total)}</td>
                <td className="td-center td-nowrap">
                  <button
                    className="btn btn-primary"
                    style={{ fontSize:12, padding:'5px 10px', marginRight:4 }}
                    onClick={() => handlePDF(inv)}
                  >↓ PDF</button>
                  <button
                    className="btn btn-danger"
                    style={{ fontSize:12, padding:'5px 10px' }}
                    onClick={() => handleDelete(inv)}
                  >Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
