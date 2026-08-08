/**
 * Invoicer Pro – Shared Utilities
 * fmt()       : Indian number formatting (₹1,23,456.00)
 * createPDF() : Generate and download a branded A4 invoice PDF via jsPDF
 */

import jsPDF from 'jspdf';

// ── Number formatter ─────────────────────────────────────────────────────────
export function fmt(n) {
  return Number(n).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// ── XSS helper ───────────────────────────────────────────────────────────────
export function escapeHTML(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ── PDF generator ─────────────────────────────────────────────────────────────
/**
 * @param {object} inv
 *   inv.ref          - e.g. "INV-0001"
 *   inv.id           - internal ID
 *   inv.customer     - customer name
 *   inv.date_display - formatted date string
 *   inv.total        - grand total (number)
 *   inv.items        - array of { item_name, price, qty }
 */
export function createPDF(inv) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });

  const PAGE_W = 595;
  const L = 40;
  const R = PAGE_W - 40;
  let y = 0;

  // ── Blue header bar ──────────────────────────────────────────────────────
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 0, PAGE_W, 8, 'F');

  y = 48;

  // ── Title ────────────────────────────────────────────────────────────────
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(28);
  doc.setTextColor(37, 99, 235);
  doc.text('INVOICE', L, y + 20);

  // ── Meta (right side) ────────────────────────────────────────────────────
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text(`Ref: ${inv.ref || '-'}`,         R, y + 8,  { align: 'right' });
  doc.text(`Date: ${inv.date_display || ''}`, R, y + 20, { align: 'right' });
  doc.text(`ID: ${inv.id || ''}`,            R, y + 32, { align: 'right' });

  y += 60;
  doc.setDrawColor(230, 238, 247);
  doc.line(L, y, R, y);
  y += 20;

  // ── From / Bill To ───────────────────────────────────────────────────────
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text('FROM',    L,       y);
  doc.text('BILL TO', L + 220, y);

  y += 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(11, 18, 32);
  doc.text('Invoicer Pro',                          L,       y);
  doc.text(inv.customer || 'Walk-in Customer',      L + 220, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text('Smart Billing Solution', L, y + 13);

  y += 38;
  doc.line(L, y, R, y);
  y += 20;

  // ── Table header row ─────────────────────────────────────────────────────
  doc.setFillColor(246, 251, 255);
  doc.rect(L, y, R - L, 24, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text('ITEM',   L + 8,   y + 16);
  doc.text('QTY',    L + 290, y + 16, { align: 'right' });
  doc.text('PRICE',  L + 380, y + 16, { align: 'right' });
  doc.text('TOTAL',  R - 8,   y + 16, { align: 'right' });

  y += 30;

  // ── Line items ───────────────────────────────────────────────────────────
  const items = inv.items || [];
  items.forEach((it, idx) => {
    if (y > 760) { doc.addPage(); y = 40; }

    if (idx % 2 === 0) {
      doc.setFillColor(249, 252, 255);
      doc.rect(L, y - 12, R - L, 22, 'F');
    }

    const itemName  = it.item_name || it.name || '';
    const unitPrice = Number(it.price) || 0;
    const qty       = Number(it.qty)   || 0;
    const lineTotal = unitPrice * qty;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(11, 18, 32);
    doc.text(itemName,              L + 8,   y);
    doc.text(String(qty),           L + 290, y, { align: 'right' });
    doc.text(`Rs.${fmt(unitPrice)}`, L + 380, y, { align: 'right' });
    doc.text(`Rs.${fmt(lineTotal)}`, R - 8,   y, { align: 'right' });

    y += 22;
  });

  // ── Totals ───────────────────────────────────────────────────────────────
  y += 10;
  doc.setDrawColor(230, 238, 247);
  doc.line(L, y, R, y);

  y += 20;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(37, 99, 235);
  doc.text(`Grand Total: Rs.${fmt(inv.total)}`, R - 8, y, { align: 'right' });

  // ── Footer note ──────────────────────────────────────────────────────────
  y += 48;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.setTextColor(107, 114, 128);
  doc.text('Thank you for your business!', L, y);

  // ── Blue footer bar ──────────────────────────────────────────────────────
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 827, PAGE_W, 4, 'F');

  doc.save(`Invoice_${inv.ref || inv.id || 'draft'}.pdf`);
}
