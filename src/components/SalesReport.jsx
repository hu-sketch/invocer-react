import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { fmt } from '../utils.js';

export default function SalesReport() {
  const { invoices, fetchReport, toast } = useApp();

  const [from,     setFrom]    = useState('');
  const [to,       setTo]      = useState('');
  const [filtered, setFiltered] = useState(invoices);
  const [loading,  setLoading]  = useState(false);

  // Default to all invoices
  useEffect(() => { setFiltered(invoices); }, [invoices]);

  async function generate() {
    setLoading(true);
    try {
      const data = await fetchReport(from, to);
      setFiltered(data);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setFrom(''); setTo('');
    setFiltered(invoices);
  }

  const totalSales = filtered.reduce((s, i) => s + (Number(i.total) || 0), 0);

  const tally = {};
  filtered.forEach(inv => {
    (inv.items || []).forEach(it => {
      const name = it.item_name || it.name;
      tally[name] = (tally[name] || 0) + Number(it.qty);
    });
  });
  const topItems = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 8);

  return (
    <section className="card">
      <div className="section-header">
        <h2>Sales Report</h2>
        <span className="small">Filter by date range &amp; analyse totals</span>
      </div>

      <div className="filters mb">
        <label>
          From:
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ width:'auto' }} />
        </label>
        <label>
          To:
          <input type="date" value={to} onChange={e => setTo(e.target.value)} style={{ width:'auto' }} />
        </label>
        <button className="btn btn-primary" onClick={generate} disabled={loading}>
          {loading ? 'Loading…' : 'Generate'}
        </button>
        <button className="btn" onClick={reset}>Reset</button>
      </div>

      <div className="report-grid">
        <div className="report-card">
          <div className="muted">Total Sales</div>
          <div className="big">₹{fmt(totalSales)}</div>
        </div>
        <div className="report-card">
          <div className="muted">Invoices</div>
          <div className="big">{filtered.length}</div>
        </div>
        <div className="report-card full">
          <div className="muted">Top Items (by qty sold)</div>
          <ol id="topItems">
            {topItems.length === 0
              ? <li style={{ color:'var(--muted)', listStyle:'none', paddingTop:8 }}>No sales in this period.</li>
              : topItems.map(([name, qty]) => (
                  <li key={name}>{name} — {qty} pcs</li>
                ))
            }
          </ol>
        </div>
      </div>
    </section>
  );
}
