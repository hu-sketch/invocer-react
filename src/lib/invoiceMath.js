/**
 * Client-side mirror of the server's invoice maths (backend/routes/sales.js).
 * Used only for the live preview in the POS; the server recomputes and is
 * the source of truth.
 */
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * @param {Array<{price:number, qty:number, tax_rate:number}>} lines
 * @param {number} discount flat amount
 */
export function computeInvoice(lines, discount = 0) {
  const withTotals = lines.map(l => ({ ...l, line_total: round2(l.qty * l.price) }));
  const subtotal = round2(withTotals.reduce((s, l) => s + l.line_total, 0));
  const disc = Math.min(Math.max(round2(discount) || 0, 0), subtotal);
  const ratio = subtotal > 0 ? (subtotal - disc) / subtotal : 0;
  for (const l of withTotals) l.tax_amount = round2(l.line_total * ratio * (l.tax_rate || 0) / 100);
  const tax_total = round2(withTotals.reduce((s, l) => s + l.tax_amount, 0));
  const total = round2(subtotal - disc + tax_total);
  return { lines: withTotals, subtotal, discount: disc, tax_total, total };
}

/** Group tax amounts by rate, e.g. for a GST summary: [{rate, taxable, tax}] */
export function taxBreakdown(items, subtotal, discount) {
  const ratio = subtotal > 0 ? (subtotal - discount) / subtotal : 0;
  const map = new Map();
  for (const it of items) {
    const rate = Number(it.tax_rate) || 0;
    const e = map.get(rate) || { rate, taxable: 0, tax: 0 };
    e.taxable += (it.line_total ?? it.qty * it.price) * ratio;
    e.tax += Number(it.tax_amount) || 0;
    map.set(rate, e);
  }
  return [...map.values()].map(e => ({ ...e, taxable: round2(e.taxable), tax: round2(e.tax) })).sort((a, b) => a.rate - b.rate);
}
