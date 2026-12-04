import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, Card, StatCard, SearchInput, StockBadge, Badge, AsyncBlock, EmptyState } from '../../components/ui/index.jsx';
import { useApi, useDebounced } from '../../hooks/useApi.js';
import { api } from '../../lib/api.js';
import { useUI } from '../../context/UIContext.jsx';
import { money, int, ymd } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';
import ProductFormModal from './ProductFormModal.jsx';
import CategoriesModal from './CategoriesModal.jsx';
import AdjustStockModal from './AdjustStockModal.jsx';

const STOCK_FILTERS = [
  { value: '', label: 'All stock levels' },
  { value: 'attention', label: 'Needs attention' },
  { value: 'low', label: 'Low stock' },
  { value: 'out', label: 'Out of stock' },
];

const marginPct = (p) => (p.price > 0 ? ((p.price - (p.cost_price || 0)) / p.price) * 100 : null);

export default function ProductsPage() {
  const { toast, confirm } = useUI();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [params] = useSearchParams();
  // Allow deep links such as /app/inventory/products?stock=attention (from the dashboard).
  const [stock, setStock] = useState(() => {
    const v = params.get('stock') || '';
    return STOCK_FILTERS.some(f => f.value === v) ? v : '';
  });
  const [showArchived, setShowArchived] = useState(false);
  const [modal, setModal] = useState(null); // {type:'form', product} | {type:'adjust', product} | {type:'categories'}
  const q = useDebounced(search.trim());

  const products = useApi('/products', {
    q, category_id: categoryId, stock, include_inactive: showArchived ? '1' : '',
  });
  const categories = useApi('/categories');
  const rows = products.data || [];

  const stats = useMemo(() => {
    const active = rows.filter(p => p.active);
    return {
      count: active.length,
      units: active.reduce((s, p) => s + Math.max(p.stock, 0), 0),
      low: active.filter(p => p.stock > 0 && p.stock <= p.reorder_level).length,
      out: active.filter(p => p.stock <= 0).length,
    };
  }, [rows]);

  const filtered = !!(q || categoryId || stock);

  async function handleDelete(p) {
    const ok = await confirm({
      title: `Remove "${p.name}"?`,
      message: 'If this product has never been sold or ordered it will be deleted permanently. Otherwise it will be archived so your invoice and purchase history stays intact.',
      confirmText: 'Remove product',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api(`/products/${p.id}`, { method: 'DELETE' });
      toast(res.message, res.archived ? 'info' : 'success');
      products.reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function handleRestore(p) {
    try {
      await api(`/products/${p.id}`, { method: 'PUT', body: { active: true } });
      toast(`"${p.name}" restored.`, 'success');
      products.reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function exportCSV() {
    downloadCSV(`products-${ymd()}.csv`, [
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Product' },
      { key: 'category_name', label: 'Category', value: r => r.category_name || '' },
      { key: 'unit', label: 'Unit' },
      { key: 'cost_price', label: 'Cost price' },
      { key: 'price', label: 'Selling price' },
      { key: 'margin', label: 'Margin %', value: r => { const m = marginPct(r); return m === null ? '' : m.toFixed(1); } },
      { key: 'tax_rate', label: 'GST %' },
      { key: 'stock', label: 'Stock' },
      { key: 'reorder_level', label: 'Reorder level' },
      { key: 'stock_value', label: 'Stock value (cost)', value: r => (r.stock * (r.cost_price || 0)).toFixed(2) },
      { key: 'active', label: 'Status', value: r => (r.active ? 'Active' : 'Archived') },
    ], rows);
  }

  return (
    <>
      <PageHeader
        title="Products"
        subtitle="Your catalogue, prices, GST rates and stock on hand."
        actions={<>
          <button className="btn" onClick={() => setModal({ type: 'categories' })}>🏷 Categories</button>
          <button className="btn" onClick={exportCSV} disabled={!rows.length}>⇩ Export CSV</button>
          <button className="btn btn-primary" onClick={() => setModal({ type: 'form', product: null })}>＋ Add product</button>
        </>}
      />

      <div className="grid-4 mb-2">
        <StatCard label="Active products" value={int(stats.count)} hint={filtered ? 'Matching filters' : 'In catalogue'} accent="blue" />
        <StatCard label="Units on hand" value={int(stats.units)} accent="green" />
        <StatCard label="Low stock" value={int(stats.low)} hint="At or below reorder level" accent="amber" />
        <StatCard label="Out of stock" value={int(stats.out)} accent="red" />
      </div>

      <Card flush>
        <div className="toolbar" style={{ padding: '14px 14px 0' }}>
          <SearchInput value={search} onChange={setSearch} placeholder="Search name or SKU…" className="grow" />
          <select value={categoryId} onChange={e => setCategoryId(e.target.value)} aria-label="Filter by category">
            <option value="">All categories</option>
            {(categories.data || []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={stock} onChange={e => setStock(e.target.value)} aria-label="Filter by stock level">
            {STOCK_FILTERS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
          <label className="checkbox-row small">
            <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />
            Show archived
          </label>
        </div>

        <AsyncBlock loading={products.loading && !products.data} error={products.error} onRetry={products.reload}>
          {rows.length === 0 ? (
            filtered ? (
              <EmptyState icon="🔍" title="No matching products" message="Try a different search or clear the filters."
                action={<button className="btn" onClick={() => { setSearch(''); setCategoryId(''); setStock(''); }}>Clear filters</button>} />
            ) : (
              <EmptyState icon="📦" title="No products yet" message="Add your first product to start selling and tracking stock."
                action={<button className="btn btn-primary" onClick={() => setModal({ type: 'form', product: null })}>＋ Add product</button>} />
            )
          ) : (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th className="num">Price</th>
                    <th className="num">Cost</th>
                    <th className="num">Margin</th>
                    <th className="num">GST</th>
                    <th>Stock</th>
                    <th className="num" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(p => {
                    const m = marginPct(p);
                    return (
                      <tr key={p.id} className={p.active ? '' : 'dimmed'}>
                        <td>
                          <div className="cell-title">{p.name} {!p.active && <Badge color="gray">Archived</Badge>}</div>
                          <div className="cell-sub mono">{p.sku}</div>
                        </td>
                        <td>{p.category_name || <span className="muted">—</span>}</td>
                        <td className="num">{money(p.price)}</td>
                        <td className="num muted">{money(p.cost_price || 0)}</td>
                        <td className={`num ${m === null ? '' : m < 0 ? 'text-danger' : m < 10 ? 'text-warning' : ''}`}>
                          {m === null || !p.cost_price ? <span className="muted">—</span> : `${m.toFixed(1)}%`}
                        </td>
                        <td className="num">{Number(p.tax_rate)}%</td>
                        <td><StockBadge stock={p.stock} reorder={p.reorder_level} unit={p.unit} /></td>
                        <td className="actions">
                          <button className="btn btn-sm" onClick={() => setModal({ type: 'form', product: p })}>Edit</button>
                          {p.active ? (
                            <>
                              <button className="btn btn-sm" onClick={() => setModal({ type: 'adjust', product: p })}>Adjust</button>
                              <button className="btn btn-sm btn-danger" onClick={() => handleDelete(p)} aria-label={`Remove ${p.name}`}>Remove</button>
                            </>
                          ) : (
                            <button className="btn btn-sm" onClick={() => handleRestore(p)}>Restore</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AsyncBlock>
      </Card>

      {modal?.type === 'form' && (
        <ProductFormModal
          product={modal.product}
          categories={categories.data || []}
          onClose={() => setModal(null)}
          onSaved={() => products.reload()}
        />
      )}
      {modal?.type === 'adjust' && (
        <AdjustStockModal product={modal.product} onClose={() => setModal(null)} onSaved={() => products.reload()} />
      )}
      {modal?.type === 'categories' && (
        <CategoriesModal
          categories={categories.data || []}
          onClose={() => setModal(null)}
          onChanged={() => { categories.reload(); products.reload(); }}
        />
      )}
    </>
  );
}
