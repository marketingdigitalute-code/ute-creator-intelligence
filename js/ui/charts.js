// =====================================================================
// Visualizaciones (Chart.js). Estilo sobrio, animación al cargar,
// valores "No disponible" como huecos (null), nunca como cero.
// =====================================================================
import { fmt, fmtCompact, isNum } from '../core/metrics.js';

const registry = new Set();
export function destroyCharts() { for (const c of registry) c.destroy(); registry.clear(); }

function base() {
  const C = globalThis.Chart; if (!C) return null;
  C.defaults.font.family = "'Inter', system-ui, sans-serif"; C.defaults.font.size = 12; C.defaults.color = '#77746F';
  C.defaults.borderColor = 'rgba(41,41,41,.07)';
  C.defaults.plugins.tooltip.backgroundColor = 'rgba(41,41,41,.95)'; C.defaults.plugins.tooltip.padding = 10; C.defaults.plugins.tooltip.cornerRadius = 10;
  C.defaults.plugins.tooltip.titleFont = { weight: '600' }; C.defaults.plugins.legend.labels.usePointStyle = true; C.defaults.plugins.legend.labels.boxWidth = 8;
  return C;
}
function mount(el, cfg) {
  const C = base(); if (!C || !el) { if (el) el.parentElement.innerHTML = '<div class="empty small">No se pudo cargar la librería de gráficos.</div>'; return null; }
  const ch = new C(el, cfg); registry.add(ch); return ch;
}
const tickFmt = (kind) => (v) => (kind === 'pct' ? `${fmt(v, 'dec')} %` : kind === 'dec' ? fmt(v, 'dec') : fmtCompact(v));
const tipFmt = (kind) => (ctx) => `${ctx.dataset.label}: ${isNum(ctx.raw) ? fmt(ctx.raw, kind || 'int') : 'No disponible'}`;

export function lineChart(el, labels, datasets, { kind = 'int', area = false, stacked = false, y2 } = {}) {
  return mount(el, { type: 'line', data: { labels, datasets: datasets.map((d, i) => ({ tension: .35, borderWidth: 2.2, pointRadius: 0, pointHoverRadius: 5, spanGaps: false,
    fill: area ? (i === 0 ? 'origin' : '-1') : false, backgroundColor: area ? hexA(d.color, .12) : d.color, borderColor: d.color, ...d })) },
  options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, animation: { duration: 900, easing: 'easeOutQuart' },
    plugins: { legend: { display: datasets.length > 1, position: 'bottom' }, tooltip: { callbacks: { label: (c) => tipFmt(c.dataset.kind || kind)(c) } } },
    scales: { x: { grid: { display: false } }, y: { stacked, beginAtZero: !y2, ticks: { callback: tickFmt(kind) } }, ...(y2 ? { y2: { position: 'right', grid: { display: false }, ticks: { callback: tickFmt(y2) } } } : {}) } } });
}
export function barChart(el, labels, datasets, { kind = 'int', horizontal = false, stacked = false, y2 } = {}) {
  return mount(el, { type: 'bar', data: { labels, datasets: datasets.map((d) => ({ borderRadius: 6, maxBarThickness: 34, backgroundColor: d.color, ...d })) },
    options: { indexAxis: horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false, animation: { duration: 800, easing: 'easeOutQuart' },
      plugins: { legend: { display: datasets.length > 1, position: 'bottom' }, tooltip: { callbacks: { label: tipFmt(kind) } } },
      scales: { [horizontal ? 'y' : 'x']: { stacked, grid: { display: false } }, [horizontal ? 'x' : 'y']: { stacked, beginAtZero: true, ticks: { callback: tickFmt(kind) } }, ...(y2 ? { y2: { position: 'right', grid: { display: false }, ticks: { callback: tickFmt(y2) } } } : {}) } } });
}
export function doughnut(el, labels, values, colors, kind = 'pct') {
  return mount(el, { type: 'doughnut', data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 2, borderColor: '#FAF9F6', hoverOffset: 6 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '64%', animation: { animateRotate: true, duration: 900 },
      plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: (c) => `${c.label}: ${fmt(c.raw, kind)}` } } } } });
}
export function scatter(el, datasets, { xLabel, yLabel, xKind = 'int', yKind = 'pct', onClick } = {}) {
  return mount(el, { type: 'scatter', data: { datasets: datasets.map((d) => ({ pointRadius: 5, pointHoverRadius: 7, backgroundColor: hexA(d.color, .65), borderColor: d.color, ...d })) },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: 700 },
      onClick: onClick ? (e, els) => { if (els[0]) onClick(datasets[els[0].datasetIndex].data[els[0].index]); } : undefined,
      plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (c) => `${c.raw.label}: ${fmt(c.raw.x, xKind)} · ${fmt(c.raw.y, yKind)}` } } },
      scales: { x: { type: 'logarithmic', title: { display: true, text: xLabel }, ticks: { callback: tickFmt(xKind) } }, y: { title: { display: true, text: yLabel }, ticks: { callback: tickFmt(yKind) } } } } });
}
export function sparkline(el, values, color = '#0F4495') {
  return mount(el, { type: 'line', data: { labels: values.map((_, i) => i), datasets: [{ data: values, borderColor: color, borderWidth: 1.6, pointRadius: 0, tension: .35, fill: 'origin', backgroundColor: hexA(color, .08), spanGaps: false }] },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: 700 }, plugins: { legend: { display: false }, tooltip: { enabled: false } }, scales: { x: { display: false }, y: { display: false } } } });
}
export function hexA(hex, a) { const h = hex.replace('#', ''); const n = parseInt(h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }
export function mountSparks(root) { for (const c of root.querySelectorAll('canvas[data-spark]')) { try { const v = JSON.parse(c.dataset.spark); sparkline(c, v.values, v.color); } catch { /* */ } } }
