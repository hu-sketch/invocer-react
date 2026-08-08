import { useState, useMemo } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { fmt, createPDF } from '../utils.js';

export default function CreateInvoice({ onSaved }) {
  const { inventory, invoices, saveInvoice, toast } = useApp();

  const [customer,      setCustomer]      = useState('');
  const [currentItems,  setCurrentItems]  = useState([]);
  const [saving,        setSaving]        = useState(false);

  // Auto-generate ref
  const nextRef = useMemo(() => {
    let max = 0;
    invoices.forEach(inv => {
      if (inv.ref?.startsWith('INV-')) {
        const n = parseInt(inv.ref.split('-')[1], 10);
        if (!isNaN(n) && n > max) max = n;
      }
    });
    return 'INV-' + String(max + 1).padStart(4, '0');
  }, [invoices]);

  const subtotal = currentItems.reduce((s, i) => s + i.qty * i.price, 0);

  function addToInvoice(item) {
    if (item.qty <= 0) { toast('Item is out of stock.', 'error'); return; }
    setCurrentItems(prev => {
      const ex = prev.find(i => i.id === item.id);
      if (ex) return prev.map(i => i.id === item.id ? { ...i, qty: i.qty + 1 } : i);
      return [...prev, { id: item.id, name: item.name, price: item.price, qty: 1 }];
    });
  }

  function removeItem(id) {
    setCurrentItems(prev => prev.filter(i => i.id !== id));
  }

  function clearInvoice() {
    setCurrentItems([]);
  }

  async function handleSave() {
    if (!currentItems.length) { toast('Add at least one item.', 'error'); return; }
    setSaving(true);
    try {
      await saveInvoice(customer || 'Walk-in Customer', currentItems);
      toast(`Invoice ${nextRef} saved.`, 'success');
      setCustomer('');
      setCurrentItems([]);
      onSaved?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  function handlePDF() {
    if (!currentItems.length) { toast('Add items before downloading.', 'error'); return; }
    createPDF({
      ref:         nextRef,
      customer:    customer || 'Walk-in Customer',
      items:       currentItems.map(i => ({ item_name: i.name, price: i.price, qty: i.qty })),
      total:       subtotal,
      date_display: new Date().toLocaleString('en-IN'),
    });
    toast('PDF downloaded.', 'success');
  }

  // Inventory adjusted for current invoice quantities
  const adjustedInventory = inventory.map(item => {
    const inInvoice = currentItems.find(i => i.id === item.id);
    return { ...item, qty: item.qty - (inInvoice?.qty || 0) };
  });

  return (
    <section className="card">
      <div className="section-header">
        <h2>Create Invoice</h2>
        <span className="small">Select products and generate a PDF</span>
      </div>

      <div className="flex-between mb">
        <input
          placeholder="Customer name"
          value={customer}
          onChange={e => setCustomer(e.target.value)}
          style={{ maxWidth: 260 }}
          autoComplete="off"
        />
        <input
          value={nextRef}
          readOnly
          style={{ maxWidth: 140, background:'var(--bg)', fontFamily:"'DM Mono',monospace", fontSize:13 }}
        />
      </div>

      <div className="two-col">
        {/* Left: Inventory selection */}
        <div>
          <h3 style={{ fontWeight:700, fontSize:15, marginBottom:12 }}>Inventory</h3>
          <div className="table-wrap-scroll">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="td-center">Price</th>
                  <th className="td-center">Qty</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {adjustedInventory.length === 0 ? (
                  <tr><td colSpan={4} style={{ padding:24, color:'var(--muted)', textAlign:'center' }}>No inventory.</td></tr>
                ) : adjustedInventory.map(item => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td className="td-center mono">₹{fmt(item.price)}</td>
                    <td className="td-center">{item.qty}</td>
                    <td className="td-center">
                      {item.qty <= 0
                        ? <span className="badge badge-red" style={{ fontSize:11 }}>Out</span>
                        : <button
                            className="btn btn-primary"
                            style={{ fontSize:12, padding:'4px 10px' }}
                            onClick={() => addToInvoice(item)}
                          >+ Add</button>
                      }
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Invoice items */}
        <div>
          <h3 style={{ fontWeight:700, fontSize:15, marginBottom:12 }}>Invoice Items</h3>
          <div className="table-wrap-scroll">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="td-center">Qty</th>
                  <th className="td-right">Price</th>
                  <th className="td-right">Total</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {currentItems.length === 0 ? (
                  <tr><td colSpan={5} style={{ padding:24, color:'var(--muted)', textAlign:'center' }}>No items added.</td></tr>
                ) : currentItems.map(it => (
                  <tr key={it.id}>
                    <td>{it.name}</td>
                    <td className="td-center mono">{it.qty}</td>
                    <td className="td-right mono">₹{fmt(it.price)}</td>
                    <td className="td-right mono">₹{fmt(it.qty * it.price)}</td>
                    <td className="td-center">
                      <button
                        className="btn btn-danger"
                        style={{ fontSize:12, padding:'4px 8px' }}
                        onClick={() => removeItem(it.id)}
                      >✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="summary">
            <div>
              <div className="muted">Subtotal</div>
              <div className="big">₹{fmt(subtotal)}</div>
            </div>
            <div className="actions-col">
              <button className="btn" onClick={clearInvoice}>Clear</button>
              <button className="btn" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button className="btn btn-primary" onClick={handlePDF}>↓ PDF</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
