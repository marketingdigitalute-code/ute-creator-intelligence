// =====================================================================
// Componentes de interfaz reutilizables (HTML como cadenas + utilidades).
// Todo texto que proviene de datos se escapa con esc().
// =====================================================================
import { GLOSSARY } from '../core/glossary.js';
import { fmt, fmtSigned, fmtCompact, isNum, NA, delta, fmtDate } from '../core/metrics.js';
import { PLATFORMS } from '../core/analytics.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICONS = {
  home: P('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>'),
  spark: P('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>'),
  users: P('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.5c2 .7 3.2 2.6 3.5 5.5"/>'),
  play: P('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M10 9l5 3-5 3z"/>'),
  star: P('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'),
  heart: P('<path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/>'),
  globe: P('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>'),
  building: P('<path d="M4 21V8l8-5 8 5v13"/><path d="M9 21v-6h6v6M8 11h.01M12 11h.01M16 11h.01"/>'),
  flag: P('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  compare: P('<path d="M7 4v16M17 4v16M3 8h8M13 16h8"/>'),
  music: P('<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  clock: P('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  clockoff: P('<path d="M20.8 13.5A9 9 0 1 0 13 20.9"/><path d="M12 7v5l2 1"/><path d="M16 16l5 5M21 16l-5 5"/>'),
  trash: P('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>'),
  clockok: P('<path d="M20.5 10.5A9 9 0 1 0 11 21"/><path d="M12 7v5l2.5 1.5"/><path d="M14.5 18.5l2.5 2.5 5-5.5"/>'),
  upload: P('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>'),
  file: P('<path d="M14 3H6a1 1 0 00-1 1v16a1 1 0 001 1h12a1 1 0 001-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
  gear: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  book: P('<path d="M4 4.5A1.5 1.5 0 015.5 3H20v16H5.5A1.5 1.5 0 004 20.5z"/><path d="M4 20.5A1.5 1.5 0 005.5 22H20"/>'),
  up: P('<path d="M6 15l6-6 6 6"/>'), down: P('<path d="M6 9l6 6 6-6"/>'), flat: P('<path d="M5 12h14"/>'),
  info: P('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
  alert: P('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>'),
  bell: P('<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 004 0"/>'),
  bulb: P('<path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.4 1 1.1 1 1.9V16h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0012 3z"/>'),
  chart: P('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  x: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  menu: P('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  download: P('<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>'),
  filter: P('<path d="M4 5h16l-6 8v5l-4 2v-7z"/>'),
  tag: P('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>'),
  trophy: P('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0zM7 6H4a3 3 0 003 4M17 6h3a3 3 0 01-3 4"/>'),
  calendar: P('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  link: P('<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>'),
  plug: P('<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 01-12 0zM12 18v4"/>'),
};

export const PLAT_COLOR = { instagram: '#D97745', facebook: '#0F4495', tiktok: '#292929' };
export const PLAT_BADGE = { instagram: 'ig', facebook: 'fb', tiktok: 'tt' };
export const SERIES = ['#0F4495', '#D97745', '#6E8BC0', '#E8561E', '#9A958E', '#F0A47D', '#2F6B5E', '#B5532A', '#4C5D7A', '#C9A27E'];
export const platBadge = (p) => `<span class="badge ${PLAT_BADGE[p] || ''}">${esc(PLATFORMS[p] || p)}</span>`;
export const sourceBadge = (s) => (s === 'demo' ? '<span class="badge demo" title="Dato ficticio de prueba">DEMO</span>' : s === 'api' ? '<span class="badge api" title="Obtenido por API oficial">API</span>' : s === 'import' ? '<span class="badge import" title="Importado desde archivo">Importado</span>' : s ? `<span class="badge">${esc(s)}</span>` : '');

/** Icono informativo con explicación del glosario (o texto libre). */
export function info(key, extra) {
  const g = GLOSSARY[key];
  const payload = g ? JSON.stringify({ t: g.name, w: g.what + (g.why ? ' ' + g.why : ''), f: g.formula, u: g.unit, p: g.platforms, x: extra }) : JSON.stringify({ t: '', w: key, x: extra });
  return `<span class="info" tabindex="0" role="button" aria-label="Qué significa" data-tip='${esc(payload)}'>i</span>`;
}

let tipEl;
export function initTooltips() {
  tipEl = document.createElement('div'); tipEl.className = 'tip'; tipEl.setAttribute('role', 'tooltip'); document.body.appendChild(tipEl);
  const show = (el) => {
    let d; try { d = JSON.parse(el.dataset.tip); } catch { return; }
    tipEl.innerHTML = `${d.t ? `<b>${esc(d.t)}</b>` : ''}${esc(d.w)}${d.u ? `<div class="u">Unidad: ${esc(d.u)}</div>` : ''}${d.f ? `<div class="f">Cómo se calcula: ${esc(d.f)}</div>` : ''}${d.p ? `<div class="f">Diferencias entre plataformas: ${esc(d.p)}</div>` : ''}${d.x ? `<div class="f">${esc(d.x)}</div>` : ''}`;
    const r = el.getBoundingClientRect(); tipEl.classList.add('show');
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    let x = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), innerWidth - tw - 8), y = r.bottom + 8;
    if (y + th > innerHeight - 8) y = r.top - th - 8;
    tipEl.style.left = `${x}px`; tipEl.style.top = `${y}px`;
  };
  const hide = () => tipEl.classList.remove('show');
  document.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); });
  document.addEventListener('mouseout', (e) => { if (e.target.closest('[data-tip]')) hide(); });
  document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); });
  document.addEventListener('focusout', hide);
  addEventListener('scroll', hide, true);
}

export function trendPill(d, kind = 'pct', inverse = false) {
  if (!d || d.trend === 'na' || !isNum(d.pct)) return `<span class="trend na">${d && isNum(d.abs) ? fmtSigned(d.abs) : 'Sin comparación'}</span>`;
  const good = inverse ? d.trend === 'down' : d.trend === 'up';
  const cls = d.trend === 'flat' ? 'flat' : good ? 'up' : 'down';
  return `<span class="trend ${cls}">${ICONS[d.trend === 'flat' ? 'flat' : d.trend]}${fmtSigned(d.pct, 'pct')}</span>`;
}

/**
 * Tarjeta de indicador: valor actual, anterior, diferencia, variación y tendencia.
 * opts: { key, label, cur, prev, kind, story, foot, inverse, spark }
 */
export function kpiCard(o) {
  const kind = o.kind || 'int';
  const d = delta(o.cur, o.prev);
  const isPctKind = kind === 'pct' || kind === 'pct2';
  const val = isNum(o.cur) ? (o.compact && o.cur >= 1e5 ? fmtCompact(o.cur) : fmt(o.cur, kind)) : NA;
  const absTxt = isNum(d.abs) ? (isPctKind ? `${fmtSigned(d.abs, 'dec')} pp` : fmtSigned(d.abs, kind === 'sec' ? 'dec' : 'int')) : '';
  return `<div class="card kpi" ${o.id ? `id="${o.id}"` : ''}>
    <div class="kpi-top"><div class="kpi-name">${esc(o.label || GLOSSARY[o.key]?.name)} ${o.key ? info(o.key, [o.tipExtra, o.foot].filter(Boolean).join(' ') || undefined) : ''}</div>${trendPill(d, 'pct', o.inverse)}</div>
    <div class="kpi-val ${isNum(o.cur) ? '' : 'na'}" ${isNum(o.cur) ? `data-count="${o.cur}" data-kind="${kind}"` : ''}>${val}</div>
    <div class="kpi-cmp"><span>antes <b class="num">${isNum(o.prev) ? (o.compact && o.prev >= 1e5 ? fmtCompact(o.prev) : fmt(o.prev, kind)) : '—'}</b></span>${absTxt ? `<span class="num">${absTxt}</span>` : ''}</div>
    ${o.spark ? `<div class="spark"><canvas data-spark='${JSON.stringify(o.spark)}'></canvas></div>` : ''}
  </div>`;
}

/** Animación de conteo para cifras grandes. */
export function animateCounts(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of $$('[data-count]', root)) {
    const target = Number(el.dataset.count), kind = el.dataset.kind; if (!isFinite(target)) continue;
    const final = el.textContent; const t0 = performance.now(), dur = 700;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); const e = 1 - (1 - k) ** 3; el.textContent = k < 1 ? fmt(target * e, kind === 'pct' ? 'pct' : kind === 'sec' ? 'sec' : 'int') : final; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}

export function section(title, sub, body, actions = '') {
  return `<section class="section"><div class="section-head"><div><h2>${title}${sub ? ` <span class="info" tabindex="0" role="button" aria-label="Más información" data-tip='${esc(JSON.stringify({ t: '', w: sub.replace(/<[^>]+>/g, '') }))}'>i</span>` : ''}</h2></div>${actions}</div>${body}</section>`;
}
export function tabs(name, items, active) {
  return `<div class="tabs" role="tablist" data-tabs="${name}">${items.map(([k, l]) => `<button role="tab" data-tab="${k}" class="${k === active ? 'on' : ''}" aria-selected="${k === active}">${esc(l)}</button>`).join('')}</div>`;
}
export function empty(title, text, action = '') {
  return `<div class="card empty"><h3>${esc(title)}</h3><p>${text}</p>${action}</div>`;
}
/** Nota secundaria: solo un icono; el texto aparece al pasar el cursor o enfocar. */
export function note(text, label = 'Nota') { return `<span class="note-i info" tabindex="0" role="button" aria-label="${esc(label)}" data-tip='${esc(JSON.stringify({ t: label === 'Nota' ? '' : label, w: String(text).replace(/<[^>]+>/g, '') }))}'>i</span>`; }
export const naCell = (v, kind) => (isNum(v) ? fmt(v, kind) : '<span class="na">No disponible</span>');

/** Tabla con columnas definidas: [{ key, label, get, kind, info, bar }] */
export function table(cols, rows, { id, sort, sortDir = 'desc', max } = {}) {
  let data = rows;
  if (sort) { const c = cols.find((x) => x.key === sort); if (c) data = [...rows].sort((a, b) => { const va = c.get(a), vb = c.get(b); if (!isNum(va)) return 1; if (!isNum(vb)) return -1; return sortDir === 'desc' ? vb - va : va - vb; }); }
  if (max) data = data.slice(0, max);
  const maxBy = Object.fromEntries(cols.filter((c) => c.bar).map((c) => [c.key, Math.max(...data.map((r) => (isNum(c.get(r)) ? c.get(r) : 0)), 1)]));
  return `<div class="table-wrap"><table ${id ? `id="${id}"` : ''}><thead><tr>${cols.map((c) => `<th class="${c.kind && c.kind !== 'text' ? 'r' : ''} ${c.sortable !== false && c.kind && c.kind !== 'text' ? 'sortable' : ''}" data-sort="${c.key}">${esc(c.label)}${c.info ? ' ' + info(c.info) : ''}${sort === c.key ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead>
  <tbody>${data.map((r) => `<tr ${r._attrs || ''}>${cols.map((c) => {
    if (!c.kind || c.kind === 'text') return `<td>${c.html ? c.html(r) : esc(c.get(r))}</td>`;
    const v = c.get(r);
    if (c.bar && isNum(v)) return `<td class="r"><div class="bar-cell"><span>${fmt(v, c.kind)}</span><span class="bar" style="width:${Math.max(4, (v / maxBy[c.key]) * 80)}px;background:${c.barColor || ''}"></span></div></td>`;
    return `<td class="r">${naCell(v, c.kind)}</td>`;
  }).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ---------- Modal, drawer, toast ----------
export function modal(html, { wide = false, onClose, guard } = {}) {
  const ov = document.createElement('div'); ov.className = 'overlay';
  ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  // guard: permite frenar el cierre (p. ej. cambios sin guardar). Solo aplica a Esc, clic afuera y botones "Cancelar/✕".
  const tryClose = () => { if (guard && !guard()) return; close(); };
  const onKey = (e) => { if (e.key === 'Escape' && ov === [...document.querySelectorAll('.overlay')].at(-1)) tryClose(); };
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-close]')) tryClose(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(ov);
  ov.querySelector('button, input, select, a')?.focus();
  return { el: ov.firstElementChild, close };
}
export function confirmBox(title, text, okLabel = 'Confirmar', danger = false) {
  return new Promise((res) => {
    const m = modal(`<div class="modal-head"><h2>${esc(title)}</h2></div><p>${text}</p><div class="row" style="justify-content:flex-end;margin-top:18px"><button class="btn" data-close>Cancelar</button><button class="btn ${danger ? 'danger' : 'primary'}" id="okbtn">${esc(okLabel)}</button></div>`, { onClose: () => res(false) });
    m.el.querySelector('#okbtn').onclick = () => { res(true); m.close(); };
  });
}
export function toast(msg, type = '') {
  let box = $('.toasts'); if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = `toast ${type}`; t.setAttribute('role', 'status'); t.textContent = msg; box.appendChild(t);
  setTimeout(() => t.remove(), 5200);
}
export const initials = (name) => String(name || '?').replace(/\(DEMO\)/, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const avatar = (c) => `<div class="avatar">${c?.photo_url ? `<img src="${esc(c.photo_url)}" alt="">` : esc(initials(c?.name))}</div>`;
const THUMB = { historia: 'HIST', imagen: 'POST', carrusel: 'CARR', reel: 'REEL', video: 'VIDEO', tiktok: 'TT', otro: '—' };
export const thumb = (p) => `<div class="thumb" style="background:${PLAT_COLOR[p.platform]}">${p.thumbnail_url && /^(https:\/\/|data:image\/)/.test(p.thumbnail_url) ? `<img src="${esc(p.thumbnail_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : esc(THUMB[p.format] || '')}</div>`;
export { fmt, fmtCompact, fmtSigned, isNum, NA, fmtDate };
