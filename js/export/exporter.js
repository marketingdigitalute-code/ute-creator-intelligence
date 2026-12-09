// =====================================================================
// Exportación: CSV, Excel (SheetJS) y PDF (jsPDF + autoTable).
// Los valores no disponibles se exportan vacíos en CSV/Excel (no como 0)
// y como "No disponible" en PDF.
// =====================================================================
import { isNum } from '../core/metrics.js';

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}
const csvCell = (v) => { if (v === null || v === undefined) return ''; const s = typeof v === 'number' ? String(v) : String(v); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCSV(rows, columns) {
  const cols = columns || Object.keys(rows[0] || {});
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n');
}
export function exportCSV(rows, filename, columns) { download(new Blob([toCSV(rows, columns)], { type: 'text/csv;charset=utf-8' }), filename); }

/** sheets: [{ name, rows: [obj], columns? }] */
export function exportXLSX(sheets, filename) {
  const X = globalThis.XLSX; if (!X) throw new Error('La librería de Excel no está cargada.');
  const wb = X.utils.book_new();
  for (const s of sheets) {
    const ws = s.aoa ? X.utils.aoa_to_sheet(s.aoa) : X.utils.json_to_sheet(s.rows.map((r) => Object.fromEntries((s.columns || Object.keys(r)).map((c) => [c, r[c] ?? null]))), { header: s.columns });
    ws['!cols'] = (s.columns || Object.keys(s.rows?.[0] || {})).map((c) => ({ wch: Math.max(12, String(c).length + 2) }));
    X.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  X.writeFile(wb, filename);
}

/**
 * report: { title, subtitle, period, sections: [{ title, text?, bullets?, table?: { head, body }, chart?: canvasEl }] }
 */
export function exportPDF(report, filename) {
  const J = globalThis.jspdf?.jsPDF; if (!J) throw new Error('La librería de PDF no está cargada.');
  const doc = new J({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 44;
  let y = M;
  const ensure = (h) => { if (y + h > H - M) { doc.addPage(); y = M; } };
  // Portada
  doc.setFillColor(15, 68, 149); doc.rect(0, 0, W, 6, 'F'); doc.setFillColor(232, 86, 30); doc.rect(W - 120, 0, 120, 6, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.setTextColor(41, 41, 41); doc.text(report.title, M, y + 20); y += 40;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(119, 116, 111);
  for (const line of doc.splitTextToSize(report.subtitle || '', W - 2 * M)) { doc.text(line, M, y); y += 15; }
  doc.text(report.period || '', M, y); y += 24;
  for (const s of report.sections) {
    ensure(60);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(41, 41, 41); doc.text(s.title, M, y); y += 8;
    doc.setDrawColor(217, 119, 69); doc.setLineWidth(1.2); doc.line(M, y, M + 40, y); y += 14;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(41, 41, 41);
    if (s.text) for (const line of doc.splitTextToSize(s.text, W - 2 * M)) { ensure(14); doc.text(line, M, y); y += 14; }
    if (s.bullets) for (const b of s.bullets) { const lines = doc.splitTextToSize(b, W - 2 * M - 14); ensure(lines.length * 14 + 4); doc.text('•', M, y); lines.forEach((l, i) => doc.text(l, M + 12, y + i * 14)); y += lines.length * 14 + 4; }
    if (s.chart) { try { const img = s.chart.toDataURL('image/png', 1); const ratio = s.chart.height / s.chart.width; const w = W - 2 * M; const h = Math.min(260, w * ratio); ensure(h + 10); doc.addImage(img, 'PNG', M, y, w, h); y += h + 10; } catch { /* */ } }
    if (s.table && doc.autoTable) {
      doc.autoTable({ startY: y, head: [s.table.head], body: s.table.body.map((r) => r.map((v) => (v === null || v === undefined ? 'No disponible' : v))), margin: { left: M, right: M },
        styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 4, textColor: [41, 41, 41] }, headStyles: { fillColor: [245, 243, 239], textColor: [119, 116, 111], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [250, 249, 246] }, columnStyles: Object.fromEntries(s.table.head.map((_, i) => [i, { halign: i === 0 ? 'left' : 'right' }])) });
      y = doc.lastAutoTable.finalY + 18;
    }
    y += 8;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(119, 116, 111); doc.text(`UTE Creator Intelligence · ${report.footer || ''} · Página ${i} de ${pages}`, M, H - 20); }
  doc.save(filename);
  return doc;
}
export const numOrNull = (v) => (isNum(v) ? Math.round(v * 100) / 100 : null);
