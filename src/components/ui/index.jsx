/**
 * Shared UI kit. Import from '../../components/ui/index.jsx'.
 */
import { useState, useId, isValidElement, cloneElement } from 'react';
import { Link } from 'react-router-dom';
import { money, moneyShort, int } from '../../lib/format.js';

export { default as Modal } from './Modal.jsx';

// ── Layout ───────────────────────────────────────────────────────────────────
export function PageHeader({ title, subtitle, actions, breadcrumb }) {
  return (
    <div className="page-header">
      <div>
        {breadcrumb && (
          <div className="breadcrumb">
            {breadcrumb.map((b, i) => (
              <span key={i}>{i > 0 && ' / '}{b.to ? <Link to={b.to}>{b.label}</Link> : b.label}</span>
            ))}
          </div>
        )}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-sub">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, flush = false, className = '' }) {
  return (
    <section className={`card${flush ? ' card-flush' : ''} ${className}`}>
      {(title || actions) && (
        <div className="card-header">
          <div>
            {title && <div className="card-title">{title}</div>}
            {subtitle && <div className="card-sub">{subtitle}</div>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({ label, value, hint, accent = 'blue', to }) {
  const body = (
    <div className={`stat-card accent-${accent}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
  return to ? <Link to={to} style={{ textDecoration: 'none', color: 'inherit' }}>{body}</Link> : body;
}

// ── States ───────────────────────────────────────────────────────────────────
export function Spinner({ small }) {
  return <span className={`spinner${small ? ' spinner-sm' : ''}`} role="status" aria-label="Loading" />;
}

export function Loading({ label = 'Loading…' }) {
  return <div className="loading-center"><Spinner /><span>{label}</span></div>;
}

export function EmptyState({ icon = '📭', title, message, action }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      {title && <div className="empty-title">{title}</div>}
      {message && <p>{message}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">⚠️</div>
      <div className="empty-title">Couldn't load this</div>
      <p>{error?.message || String(error)}</p>
      {onRetry && <button className="btn" onClick={onRetry}>Try again</button>}
    </div>
  );
}

/** Render loading / error / children in one go. */
export function AsyncBlock({ loading, error, onRetry, children }) {
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading) return <Loading />;
  return children;
}

// ── Badges ───────────────────────────────────────────────────────────────────
export function Badge({ color = 'gray', children }) {
  return <span className={`badge badge-${color}`}>{children}</span>;
}

const INVOICE_STATUS = { paid: ['green', 'Paid'], partial: ['amber', 'Partial'], unpaid: ['red', 'Unpaid'], void: ['gray', 'Void'] };
export function InvoiceStatusBadge({ status }) {
  const [c, l] = INVOICE_STATUS[status] || ['gray', status];
  return <Badge color={c}>{l}</Badge>;
}

const PO_STATUS = { ordered: ['blue', 'Ordered'], received: ['green', 'Received'], cancelled: ['gray', 'Cancelled'] };
export function POStatusBadge({ status }) {
  const [c, l] = PO_STATUS[status] || ['gray', status];
  return <Badge color={c}>{l}</Badge>;
}

const ROLE = { admin: ['purple', 'Admin'], sales: ['blue', 'Sales'], inventory: ['amber', 'Inventory'] };
export function RoleBadge({ role }) {
  const [c, l] = ROLE[role] || ['gray', role];
  return <Badge color={c}>{l}</Badge>;
}

export function StockBadge({ stock, reorder = 0, unit = '' }) {
  if (stock <= 0) return <Badge color="red">Out of stock</Badge>;
  if (stock <= reorder) return <Badge color="amber">{int(stock)} {unit} · Low</Badge>;
  return <Badge color="green">{int(stock)} {unit}</Badge>;
}

const MOVE = { opening: ['gray', 'Opening'], sale: ['blue', 'Sale'], purchase: ['green', 'Purchase'], adjustment: ['amber', 'Adjustment'], void: ['purple', 'Void return'] };
export function MovementTypeBadge({ type }) {
  const [c, l] = MOVE[type] || ['gray', type];
  return <Badge color={c}>{l}</Badge>;
}

// ── Form bits ────────────────────────────────────────────────────────────────
export function Field({ label, hint, error, children, className = '' }) {
  // Link the label to a single child control for screen readers / click-to-focus.
  const autoId = useId();
  let control = children;
  let forId;
  if (label && isValidElement(children)) {
    forId = children.props.id || autoId;
    control = cloneElement(children, { id: forId, 'aria-invalid': error ? true : undefined });
  }
  return (
    <div className={`field ${className}`}>
      {label && <label className="field-label" htmlFor={forId}>{label}</label>}
      {control}
      {error ? <div className="field-error">{error}</div> : hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className = '' }) {
  return (
    <div className={`search-input ${className}`}>
      <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

export function passwordScore(v) {
  let s = 0;
  if (v.length >= 8) s++;
  if (v.length >= 12) s++;
  if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++;
  if (/\d/.test(v)) s++;
  if (/[^A-Za-z0-9]/.test(v)) s++;
  return s;
}

export function PasswordInput({ value, onChange, showStrength = false, ...rest }) {
  const [show, setShow] = useState(false);
  const s = passwordScore(value || '');
  const colors = ['#ef4444', '#ef4444', '#f97316', '#eab308', '#22c55e', '#16a34a'];
  return (
    <>
      <div className="pwd-wrap">
        <input type={show ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)} {...rest} />
        <button type="button" className="pwd-toggle" onClick={() => setShow(x => !x)} tabIndex={-1}>{show ? 'Hide' : 'Show'}</button>
      </div>
      {showStrength && value && (
        <div className="strength-bar"><div className="strength-fill" style={{ width: `${Math.max(s, 1) * 20}%`, background: colors[s] }} /></div>
      )}
    </>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(t => (
        <button key={t.value} role="tab" aria-selected={value === t.value}
          className={`tab${value === t.value ? ' active' : ''}`} onClick={() => onChange(t.value)}>
          {t.label}{t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Pagination({ total, limit, offset, onChange }) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.ceil(total / limit);
  return (
    <div className="pagination">
      <span>Showing {int(offset + 1)}–{int(Math.min(offset + limit, total))} of {int(total)}</span>
      <div className="row">
        <button className="btn btn-sm" disabled={page <= 1} onClick={() => onChange(offset - limit)}>← Prev</button>
        <span>Page {page} / {pages}</span>
        <button className="btn btn-sm" disabled={page >= pages} onClick={() => onChange(offset + limit)}>Next →</button>
      </div>
    </div>
  );
}

// ── Charts (dependency-free SVG) ─────────────────────────────────────────────
/**
 * Vertical bar chart.
 * @param data [{label, value}]  @param format value formatter for tooltip/axis
 */
export function BarChart({ data, height = 200, format = moneyShort, tooltipFormat = money }) {
  if (!data?.length) return <EmptyState icon="📊" message="No data for this period." />;
  const W = 640, H = height, padL = 46, padB = 24, padT = 8;
  const max = Math.max(...data.map(d => d.value), 0) || 1;
  const nice = niceMax(max);
  const bw = (W - padL) / data.length;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const labelEvery = Math.ceil(data.length / 10);
  return (
    <svg className="bar-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bar chart">
      {ticks.map(t => {
        const y = padT + (H - padT - padB) * (1 - t);
        return (
          <g key={t}>
            <line className="grid-line" x1={padL} x2={W} y1={y} y2={y} />
            <text x={padL - 6} y={y + 3} textAnchor="end">{format(nice * t)}</text>
          </g>
        );
      })}
      {data.map((d, i) => {
        const h = ((H - padT - padB) * d.value) / nice;
        const x = padL + i * bw + bw * 0.18;
        return (
          <g key={i}>
            <rect className="bar" x={x} y={H - padB - h} width={bw * 0.64} height={Math.max(h, d.value > 0 ? 2 : 0)} rx="3">
              <title>{`${d.label}: ${tooltipFormat(d.value)}`}</title>
            </rect>
            {i % labelEvery === 0 && <text x={x + bw * 0.32} y={H - 8} textAnchor="middle">{d.short ?? d.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** Horizontal bar list: [{label, value, display}] */
export function HBarList({ items, empty = 'Nothing to show yet.' }) {
  if (!items?.length) return <p className="muted small">{empty}</p>;
  const max = Math.max(...items.map(i => i.value), 0) || 1;
  return (
    <div className="hbar-list">
      {items.map((it, i) => (
        <div className="hbar-row" key={i}>
          <span className="truncate">{it.label}</span>
          <span className="strong small">{it.display ?? it.value}</span>
          <div className="hbar-track"><div className="hbar-fill" style={{ width: `${(it.value / max) * 100}%`, background: it.color }} /></div>
        </div>
      ))}
    </div>
  );
}
