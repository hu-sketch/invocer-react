import { Link } from 'react-router-dom';
import { PageHeader, Card, StatCard, AsyncBlock, EmptyState, StockBadge, HBarList } from '../../components/ui/index.jsx';
import { useApi } from '../../hooks/useApi.js';
import { money, moneyShort, int, ymd } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';

/** Days of stock left at the last-30-day sales rate. */
const daysOfCover = (stock, sold30) => (sold30 > 0 ? Math.max(stock, 0) / (sold30 / 30) : null);

export default function InventoryReportPage() {
  const report = useApi('/reports/inventory');
  const d = report.data;
  const s = d?.summary;
  const margin = s ? s.value_retail - s.value_cost : 0;
  const marginPct = s && s.value_retail > 0 ? (margin / s.value_retail) * 100 : 0;
  const lowIds = (d?.low_stock || []).map(p => p.id).join(',');

  const exportCategories = () => downloadCSV(`stock-by-category-${ymd()}.csv`, [
    { key: 'category', label: 'Category' },
    { key: 'products', label: 'Products' },
    { key: 'units', label: 'Units' },
    { key: 'value_cost', label: 'Value at cost' },
    { key: 'value_retail', label: 'Value at retail' },
  ], d.by_category);

  const exportLow = () => downloadCSV(`low-stock-${ymd()}.csv`, [
    { key: 'sku', label: 'SKU' },
    { key: 'name', label: 'Product' },
    { key: 'stock', label: 'Stock' },
    { key: 'reorder_level', label: 'Reorder level' },
    { key: 'unit', label: 'Unit' },
  ], d.low_stock);

  const exportMovers = () => downloadCSV(`fast-movers-${ymd()}.csv`, [
    { key: 'sku', label: 'SKU' },
    { key: 'name', label: 'Product' },
    { key: 'sold_30d', label: 'Sold (30 days)' },
    { key: 'stock', label: 'Stock' },
    { key: 'cover', label: 'Days of cover', value: r => { const c = daysOfCover(r.stock, r.sold_30d); return c === null ? '' : c.toFixed(1); } },
  ], d.fast_movers);

  return (
    <>
      <PageHeader
        title="Stock Report"
        subtitle="Inventory value, low-stock alerts and sales velocity."
        actions={<button className="btn" onClick={report.reload} disabled={report.loading}>↻ Refresh</button>}
      />

      <AsyncBlock loading={report.loading && !d} error={report.error} onRetry={report.reload}>
        {d && (
          <div className="stack">
            <div className="grid-3">
              <StatCard label="Stock value (cost)" value={money(s.value_cost)} hint="What you paid" accent="blue" />
              <StatCard label="Stock value (retail)" value={money(s.value_retail)} hint="At selling price, before GST" accent="purple" />
              <StatCard label="Potential margin" value={money(margin)} hint={s.value_retail > 0 ? `${marginPct.toFixed(1)}% of retail value` : undefined} accent="green" />
              <StatCard label="Units on hand" value={int(s.units)} hint={`${int(s.products)} active products`} accent="blue" />
              <StatCard label="Low stock" value={int(s.low_stock)} hint="At or below reorder level" accent="amber" to="/app/inventory/products" />
              <StatCard label="Out of stock" value={int(s.out_of_stock)} accent="red" to="/app/inventory/products" />
            </div>

            <div className="grid-2">
              <Card title="Value by category" subtitle="Retail value of stock on hand"
                actions={<button className="btn btn-sm" onClick={exportCategories} disabled={!d.by_category.length}>⇩ CSV</button>}>
                {d.by_category.length === 0 ? <p className="muted small">No products yet.</p> : (
                  <>
                    <HBarList items={d.by_category.map(c => ({ label: c.category, value: c.value_retail || 0, display: moneyShort(c.value_retail || 0) }))} />
                    <div className="table-wrap mt-2">
                      <table>
                        <thead><tr><th>Category</th><th className="num">Products</th><th className="num">Units</th><th className="num">At cost</th><th className="num">At retail</th></tr></thead>
                        <tbody>
                          {d.by_category.map(c => (
                            <tr key={c.category}>
                              <td>{c.category}</td>
                              <td className="num">{int(c.products)}</td>
                              <td className="num">{int(c.units)}</td>
                              <td className="num">{money(c.value_cost)}</td>
                              <td className="num">{money(c.value_retail)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </Card>

              <Card title="Needs reordering" subtitle={`${int(d.low_stock.length)} product(s) at or below reorder level`}
                actions={<>
                  <button className="btn btn-sm" onClick={exportLow} disabled={!d.low_stock.length}>⇩ CSV</button>
                  {d.low_stock.length > 0 && (
                    <Link className="btn btn-sm btn-primary" to={`/app/inventory/purchase-orders?new=1&product_id=${lowIds}`}>Create PO</Link>
                  )}
                </>}>
                {d.low_stock.length === 0 ? (
                  <EmptyState icon="✅" title="All stocked up" message="No products are at or below their reorder level." />
                ) : (
                  <div className="table-wrap table-scroll">
                    <table>
                      <thead><tr><th>Product</th><th className="num">Reorder at</th><th>Stock</th></tr></thead>
                      <tbody>
                        {d.low_stock.map(p => (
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
            </div>

            <Card title="Fast movers" subtitle="Units sold in the last 30 days and how long current stock will last at that rate"
              actions={<button className="btn btn-sm" onClick={exportMovers} disabled={!d.fast_movers.length}>⇩ CSV</button>} flush>
              {d.fast_movers.length === 0 ? <EmptyState icon="📈" message="No products yet." /> : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Product</th><th className="num">Sold (30d)</th><th className="num">In stock</th><th className="num">Days of cover</th></tr>
                    </thead>
                    <tbody>
                      {d.fast_movers.map(p => {
                        const cover = daysOfCover(p.stock, p.sold_30d);
                        const cls = cover === null ? 'muted' : cover < 7 ? 'text-danger strong' : cover < 21 ? 'text-warning strong' : '';
                        return (
                          <tr key={p.id}>
                            <td><div className="cell-title">{p.name}</div><div className="cell-sub mono">{p.sku}</div></td>
                            <td className="num">{int(p.sold_30d)}</td>
                            <td className="num">{int(p.stock)}</td>
                            <td className={`num ${cls}`}>{cover === null ? '—' : cover >= 999 ? '999+' : Math.floor(cover)}</td>
                          </tr>
                        );
                      })}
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
