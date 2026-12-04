/**
 * Export rows to a CSV file download.
 * @param {string} filename
 * @param {Array<{key:string, label:string, value?:(row)=>any}>} columns
 * @param {Array<object>} rows
 */
export function downloadCSV(filename, columns, rows) {
  const esc = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    // Neutralise spreadsheet formula injection.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    columns.map(c => esc(c.label)).join(','),
    ...rows.map(r => columns.map(c => esc(c.value ? c.value(r) : r[c.key])).join(',')),
  ];
  // BOM so Excel opens UTF-8 (₹ etc.) correctly.
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
