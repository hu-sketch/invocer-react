/**
 * Branded A4 tax-invoice PDF (jsPDF).
 * jsPDF's built-in fonts are Latin-1 only, so "₹" is written as "Rs.".
 */
import jsPDF from 'jspdf';
import { fmtNumber, fmtDateTime } from './format.js';
import { taxBreakdown } from './invoiceMath.js';

const BLUE = [37, 99, 235];
const INK = [11, 18, 32];
const MUTED = [100, 116, 139];
const LINE = [228, 235, 243];

const pdfSafe = (s) => String(s ?? '').replace(/₹/g, 'Rs.').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

/**
 * @param {object} inv  full invoice from GET /api/invoices/:id
 * @param {object} settings  from GET /api/settings
 */
export function createInvoicePDF(inv, settings = {}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = 595, L = 40, R = W - 40;
  const sym = pdfSafe(settings.currency_symbol || '₹') || 'Rs.';
  const m = (n) => `${sym}${fmtNumber(n)}`;
  let y;

  const text = (s, x, yy, opts) => doc.text(pdfSafe(s), x, yy, opts);
  const font = (style, size, color = INK) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };
  const hr = (yy) => { doc.setDrawColor(...LINE); doc.setLineWidth(0.8); doc.line(L, yy, R, yy); };

  // Header band
  doc.setFillColor(...BLUE);
  doc.rect(0, 0, W, 6, 'F');

  // Company block
  y = 50;
  font('bold', 18, INK);
  text(settings.company_name || 'Invoicer Pro', L, y);
  font('normal', 9, MUTED);
  const companyLines = [
    settings.company_tagline,
    settings.company_address,
    [settings.company_phone, settings.company_email].filter(Boolean).join('  ·  '),
    settings.company_gstin ? `GSTIN: ${settings.company_gstin}` : '',
  ].filter(Boolean);
  companyLines.forEach((l, i) => {
    const wrapped = doc.splitTextToSize(pdfSafe(l), 260);
    doc.text(wrapped, L, y + 14 + i * 12);
  });

  // Title + meta
  font('bold', 22, BLUE);
  text(inv.tax_total > 0 ? 'TAX INVOICE' : 'INVOICE', R, y, { align: 'right' });
  font('normal', 9, MUTED);
  text(`Invoice No:  ${inv.number}`, R, y + 16, { align: 'right' });
  text(`Date:  ${fmtDateTime(inv.created_at)}`, R, y + 28, { align: 'right' });
  if (inv.created_by_name) text(`Billed by:  ${inv.created_by_name}`, R, y + 40, { align: 'right' });

  y = Math.max(y + 14 + companyLines.length * 12, y + 52) + 14;
  hr(y);
  y += 20;

  // Bill to
  font('bold', 8, MUTED);
  text('BILL TO', L, y);
  font('bold', 11, INK);
  text(inv.customer_name || 'Walk-in Customer', L, y + 15);
  font('normal', 9, MUTED);
  const custLines = [inv.customer_address, inv.customer_phone, inv.customer_email,
    inv.customer_gstin ? `GSTIN: ${inv.customer_gstin}` : ''].filter(Boolean);
  custLines.forEach((l, i) => doc.text(doc.splitTextToSize(pdfSafe(l), 280), L, y + 28 + i * 12));

  // Status stamp
  const statusColor = { paid: [22, 163, 74], partial: [217, 119, 6], unpaid: [220, 38, 38], void: [100, 116, 139] }[inv.status] || MUTED;
  font('bold', 12, statusColor);
  text(String(inv.status || '').toUpperCase(), R, y + 15, { align: 'right' });

  y += 28 + Math.max(custLines.length, 1) * 12 + 12;

  // Items table
  const cols = { n: L + 8, item: L + 30, qty: L + 300, rate: L + 370, tax: L + 430, amt: R - 8 };
  doc.setFillColor(246, 249, 253);
  doc.rect(L, y, R - L, 24, 'F');
  font('bold', 8, MUTED);
  text('#', cols.n, y + 15);
  text('ITEM', cols.item, y + 15);
  text('QTY', cols.qty, y + 15, { align: 'right' });
  text('RATE', cols.rate, y + 15, { align: 'right' });
  text('GST', cols.tax, y + 15, { align: 'right' });
  text('AMOUNT', cols.amt, y + 15, { align: 'right' });
  y += 24;

  (inv.items || []).forEach((it, idx) => {
    const nameLines = doc.splitTextToSize(pdfSafe(it.name), 250);
    const rowH = Math.max(22, 10 + nameLines.length * 11 + (it.sku ? 10 : 0));
    if (y + rowH > 760) { doc.addPage(); y = 50; }
    font('normal', 9.5, INK);
    text(String(idx + 1), cols.n, y + 15);
    doc.text(nameLines, cols.item, y + 15);
    if (it.sku) { font('normal', 7.5, MUTED); text(it.sku, cols.item, y + 15 + nameLines.length * 11); font('normal', 9.5, INK); }
    text(String(it.qty), cols.qty, y + 15, { align: 'right' });
    text(m(it.price), cols.rate, y + 15, { align: 'right' });
    text(`${Number(it.tax_rate) || 0}%`, cols.tax, y + 15, { align: 'right' });
    text(m(it.line_total), cols.amt, y + 15, { align: 'right' });
    y += rowH;
    hr(y);
  });

  // Totals
  if (y > 640) { doc.addPage(); y = 50; }
  y += 18;
  const tx = R - 200;
  const totalRow = (label, value, bold = false, color = INK) => {
    font(bold ? 'bold' : 'normal', bold ? 12 : 9.5, bold ? color : MUTED);
    text(label, tx, y);
    font(bold ? 'bold' : 'normal', bold ? 12 : 9.5, color);
    text(value, R - 8, y, { align: 'right' });
    y += bold ? 20 : 15;
  };
  totalRow('Subtotal', m(inv.subtotal));
  if (inv.discount > 0) totalRow('Discount', `- ${m(inv.discount)}`);
  for (const t of taxBreakdown(inv.items || [], inv.subtotal, inv.discount)) {
    if (t.tax > 0) totalRow(`GST @ ${t.rate}% on ${m(t.taxable)}`, m(t.tax));
  }
  doc.setDrawColor(...LINE); doc.line(tx, y - 8, R, y - 8);
  y += 4;
  totalRow('Total', m(inv.total), true, BLUE);
  if (inv.amount_paid > 0) totalRow('Paid', m(inv.amount_paid));
  if (inv.status !== 'void' && inv.total - inv.amount_paid > 0.005) totalRow('Balance due', m(inv.total - inv.amount_paid), true, [220, 38, 38]);

  // Notes / footer
  y += 16;
  if (inv.notes) {
    font('bold', 8, MUTED); text('NOTES', L, y);
    font('normal', 9, INK); doc.text(doc.splitTextToSize(pdfSafe(inv.notes), R - L), L, y + 13);
    y += 40;
  }
  if (inv.status === 'void') {
    font('bold', 9, [220, 38, 38]);
    text(`VOID — ${inv.void_reason || ''}`, L, y);
    y += 16;
  }
  font('italic', 9, MUTED);
  text(settings.invoice_footer || 'Thank you for your business!', L, Math.min(y + 10, 800));
  font('normal', 7.5, MUTED);
  text('This is a computer-generated invoice.', R, 815, { align: 'right' });

  doc.setFillColor(...BLUE);
  doc.rect(0, 836, W, 6, 'F');

  doc.save(`${inv.number}.pdf`);
}

/** Purchase-order PDF for sending to suppliers. */
export function createPurchaseOrderPDF(po, settings = {}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = 595, L = 40, R = W - 40;
  const sym = pdfSafe(settings.currency_symbol || '₹') || 'Rs.';
  const m = (n) => `${sym}${fmtNumber(n)}`;
  const text = (s, x, yy, opts) => doc.text(pdfSafe(s), x, yy, opts);
  const font = (style, size, color = INK) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };

  doc.setFillColor(...BLUE); doc.rect(0, 0, W, 6, 'F');
  let y = 50;
  font('bold', 18); text(settings.company_name || 'Invoicer Pro', L, y);
  font('normal', 9, MUTED);
  if (settings.company_address) text(settings.company_address, L, y + 14);
  if (settings.company_gstin) text(`GSTIN: ${settings.company_gstin}`, L, y + 26);
  font('bold', 20, BLUE); text('PURCHASE ORDER', R, y, { align: 'right' });
  font('normal', 9, MUTED);
  text(`PO No:  ${po.number}`, R, y + 16, { align: 'right' });
  text(`Date:  ${fmtDateTime(po.created_at)}`, R, y + 28, { align: 'right' });
  text(`Status:  ${String(po.status).toUpperCase()}`, R, y + 40, { align: 'right' });

  y += 70;
  font('bold', 8, MUTED); text('SUPPLIER', L, y);
  font('bold', 11); text(po.supplier_name, L, y + 15);
  y += 40;

  doc.setFillColor(246, 249, 253); doc.rect(L, y, R - L, 24, 'F');
  font('bold', 8, MUTED);
  text('ITEM', L + 8, y + 15); text('QTY', L + 320, y + 15, { align: 'right' });
  text('UNIT COST', L + 420, y + 15, { align: 'right' }); text('AMOUNT', R - 8, y + 15, { align: 'right' });
  y += 24;
  for (const it of po.items || []) {
    if (y > 760) { doc.addPage(); y = 50; }
    font('normal', 9.5);
    text(`${it.product_name} (${it.sku})`, L + 8, y + 15);
    text(`${it.qty} ${it.unit || ''}`, L + 320, y + 15, { align: 'right' });
    text(m(it.cost_price), L + 420, y + 15, { align: 'right' });
    text(m(it.qty * it.cost_price), R - 8, y + 15, { align: 'right' });
    y += 22;
    doc.setDrawColor(...LINE); doc.line(L, y, R, y);
  }
  y += 22;
  font('bold', 12, BLUE); text(`Total: ${m(po.total)}`, R - 8, y, { align: 'right' });
  if (po.notes) { y += 30; font('bold', 8, MUTED); text('NOTES', L, y); font('normal', 9); doc.text(doc.splitTextToSize(pdfSafe(po.notes), R - L), L, y + 13); }
  doc.setFillColor(...BLUE); doc.rect(0, 836, W, 6, 'F');
  doc.save(`${po.number}.pdf`);
}
