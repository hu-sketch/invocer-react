import { useState } from 'react';
import { PageHeader, Card, MovementTypeBadge, AsyncBlock, EmptyState, Pagination } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { int, fmtDateTime, ymd } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';
import AdjustStockModal from './AdjustStockModal.jsx';

const TYPES = [
  { value: '', label: 'All movement types' },
  { value: 'sale', label: 'Sales' },
  { value: 'purchase', label: 'Purchases' },
  { value: 'adjustment', label: 'Adjustments' },
  { value: 'void', label: 'Void returns' },
  { value: 'opening', label: 'Opening stock' },
];

const LIMIT = 50;

export default function StockPage() {
  const { toast } = useUI();
  const [productId, setProductId] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [offset, setOffset] = useState(0);
  const [adjusting, setAdjusting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const filters = { product_id: productId, type, from, to };
  const moves = useApi('/stock/movements', { ...filters, limit: LIMIT, offset });
  const products = useApi('/products');

  // Any filter change resets to the first page.
  const setFilter = (setter) => (e) => { setter(e.target.value); setOffset(0); };
  const hasFilters = !!(productId || type || from || to);

  async function exportCSV() {
    setExporting(true);
    try {
      const all = await api('/stock/movements', { query: { ...filters, limit: 500 } });
      downloadCSV(`stock-ledger-${ymd()}.csv`, [
        { key: 'created_at', label: 'Date', value: r => fmtDateTime(r.created_at) },
        { key: 'sku', label: 'SKU' },
        { key: 'product_name', label: 'Product' },
        { key: 'type', label: 'Type' },
        { key: 'change', label: 'Change' },
        { key: 'balance_after', label: 'Balance after' },
        { key: 'reference', label: 'Reference' },
        { key: 'note', label: 'Note' },
        { key: 'user_name', label: 'User', value: r => r.user_name || '' },
      ], all.rows);
      if (all.total > all.rows.length) toast(`Exported the latest ${all.rows.length} of ${all.total} movements. Narrow the filters to export older ones.`, 'info');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setExporting(false);
    }
  }

  const rows = moves.data?.rows || [];

  return (
    <>
      <PageHeader
        title="Stock Ledger"
        subtitle="Every change to stock on hand: sales, purchases, adjustments and returns."
        actions={<>
          <button className="btn" onClick={exportCSV} disabled={exporting || !rows.length}>{exporting ? 'Exporting…' : '⇩ Export CSV'}</button>
          <button className="btn btn-primary" onClick={() => setAdjusting(true)}>＋ New adjustment</button>
        </>}
      />

      <Card flush>
        <div className="toolbar" style={{ padding: '14px 14px 0' }}>
          <select value={productId} onChange={setFilter(setProductId)} aria-label="Filter by product" style={{ minWidth: 220 }}>
            <option value="">All products</option>
            {(products.data || []).map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
          </select>
          <select value={type} onChange={setFilter(setType)} aria-label="Filter by type">
            {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <label>From <input type="date" value={from} max={to || undefined} onChange={setFilter(setFrom)} aria-label="From date" /></label>
          <label>To <input type="date" value={to} min={from || undefined} onChange={setFilter(setTo)} aria-label="To date" /></label>
          {hasFilters && (
            <button className="btn btn-ghost btn-sm" onClick={() => { setProductId(''); setType(''); setFrom(''); setTo(''); setOffset(0); }}>Clear</button>
          )}
        </div>

        <AsyncBlock loading={moves.loading && !moves.data} error={moves.error} onRetry={moves.reload}>
          {rows.length === 0 ? (
            <EmptyState icon="⇅" title={hasFilters ? 'No movements match' : 'No stock movements yet'}
              message={hasFilters ? 'Try widening the date range or clearing filters.' : 'Movements appear here as you add products, sell, receive purchase orders and adjust stock.'} />
          ) : (
            <>
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Product</th>
                      <th>Type</th>
                      <th className="num">Change</th>
                      <th className="num">Balance</th>
                      <th>Reference</th>
                      <th>Note</th>
                      <th>By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(m => (
                      <tr key={m.id}>
                        <td className="nowrap small">{fmtDateTime(m.created_at)}</td>
                        <td>
                          <div className="cell-title">{m.product_name}</div>
                          <div className="cell-sub mono">{m.sku}</div>
                        </td>
                        <td><MovementTypeBadge type={m.type} /></td>
                        <td className={`num mono strong ${m.change > 0 ? 'text-success' : 'text-danger'}`}>
                          {m.change > 0 ? '+' : '−'}{int(Math.abs(m.change))}
                        </td>
                        <td className="num mono">{int(m.balance_after)}</td>
                        <td className="mono small">{m.reference || <span className="muted">—</span>}</td>
                        <td className="small" style={{ maxWidth: 220 }}>{m.note || <span className="muted">—</span>}</td>
                        <td className="small nowrap">{m.user_name || <span className="muted">System</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination total={moves.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
            </>
          )}
        </AsyncBlock>
      </Card>

      {adjusting && (
        <AdjustStockModal
          products={products.data || []}
          onClose={() => setAdjusting(false)}
          onSaved={() => { moves.reload(); products.reload(); }}
        />
      )}
    </>
  );
}
