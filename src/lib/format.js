/**
 * Formatting helpers. The server stores timestamps as UTC 'YYYY-MM-DD HH:MM:SS'.
 */

let currencySymbol = '₹';
/** Called by AuthContext when settings load. */
export const setCurrencySymbol = (s) => { currencySymbol = s || '₹'; };
export const getCurrencySymbol = () => currencySymbol;

const numFmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const intFmt = new Intl.NumberFormat('en-IN');

/** 1234.5 → "1,234.50" */
export const fmtNumber = (n) => numFmt.format(Number(n) || 0);
/** 1234.5 → "₹1,234.50" */
export const money = (n) => {
  const v = Number(n) || 0;
  return (v < 0 ? '-' : '') + currencySymbol + numFmt.format(Math.abs(v));
};
/** Compact money for charts/tiles: ₹1.2L, ₹3.4Cr, ₹12.5K */
export const moneyShort = (n) => {
  const v = Math.abs(Number(n) || 0);
  const sign = n < 0 ? '-' : '';
  if (v >= 1e7) return `${sign}${currencySymbol}${(v / 1e7).toFixed(1)}Cr`;
  if (v >= 1e5) return `${sign}${currencySymbol}${(v / 1e5).toFixed(1)}L`;
  if (v >= 1e3) return `${sign}${currencySymbol}${(v / 1e3).toFixed(1)}K`;
  return `${sign}${currencySymbol}${Math.round(v)}`;
};
export const int = (n) => intFmt.format(Number(n) || 0);

/** Parse a server UTC timestamp into a Date. */
export function parseDate(s) {
  if (!s) return null;
  if (s instanceof Date) return s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T00:00:00`);
  return new Date(s.includes('T') ? s : `${s.replace(' ', 'T')}Z`);
}

export function fmtDate(s) {
  const d = parseDate(s);
  return d ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
}
export function fmtDateTime(s) {
  const d = parseDate(s);
  return d ? d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
}
export function fmtRelative(s) {
  const d = parseDate(s);
  if (!d) return '—';
  const sec = Math.round((Date.now() - d.getTime()) / 1000);
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  if (sec < 86400 * 7) return `${Math.floor(sec / 86400)}d ago`;
  return fmtDate(s);
}

/** Local YYYY-MM-DD (for <input type="date"> values and API queries). */
export const ymd = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daysAgo = (n) => ymd(new Date(Date.now() - n * 86400000));

export const initials = (name = '') =>
  name.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || '?';

export const titleCase = (s = '') => s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
