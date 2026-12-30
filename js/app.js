// =====================================================================
// Arranque, navegación, filtros globales, tutorial y glosario.
// =====================================================================
import { store, signIn, loadProfile, signOut } from './core/store.js';
import { resolvePeriod, previousPeriod, fmtDate, ymd } from './core/metrics.js';
import { enrichPosts, PLATFORMS, FORMATS_PL, FUNNEL } from './core/analytics.js';
import { GLOSSARY } from './core/glossary.js';
import { buildDemo } from './core/demo.js';
import { ICONS, esc, $, $$, initTooltips, modal, toast, animateCounts } from './ui/components.js';
import { destroyCharts, mountSparks } from './ui/charts.js';
import { VIEWS, NAV, navFor, CREATOR_VIEWS, REDIRECT } from './views/index.js';
import { mountQuestions } from './views/ask.js';
import { monthCounts, monthTitle } from './core/query.js';
import { alertBell, alertBanner, openAlerts } from './views/alerts.js';
import { planBadge } from './views/plan.js';
import { loadDashSel } from './views/faculties.js';
import { pendingCount } from './views/comments.js';
import { watchVersion } from './core/fresh.js';
import { canRemind, initAvisos, openReady, openSetup } from './views/aviso.js';

const ARTI = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><line x1="28" y1="5" x2="28" y2="12" stroke="#F28B30" stroke-width="2.5" stroke-linecap="round"/><circle cx="28" cy="5" r="3.2" fill="#F28B30"/><rect x="5" y="25" width="5" height="11" rx="2.5" fill="#F28B30"/><rect x="46" y="25" width="5" height="11" rx="2.5" fill="#F28B30"/><rect x="8" y="12" width="40" height="34" rx="14" fill="#1C4FC4"/><rect x="13" y="17" width="30" height="24" rx="10" fill="#EAF2FF"/><circle cx="22" cy="27" r="3.6" fill="#0E2F86"/><circle cx="34" cy="27" r="3.6" fill="#0E2F86"/><circle cx="23.2" cy="25.8" r="1.2" fill="#fff"/><circle cx="35.2" cy="25.8" r="1.2" fill="#fff"/><circle cx="17.5" cy="33" r="2.4" fill="#FF9EC4" opacity=".85"/><circle cx="38.5" cy="33" r="2.4" fill="#FF9EC4" opacity=".85"/><path d="M23 33.5q5 4.5 10 0" fill="none" stroke="#0E2F86" stroke-width="2.2" stroke-linecap="round"/><line x1="52" y1="53" x2="60" y2="61" stroke="#F28B30" stroke-width="5" stroke-linecap="round"/><circle cx="46" cy="47" r="9.5" fill="#BFE3FF" fill-opacity=".75" stroke="#0E2F86" stroke-width="3.5"/><path d="M41.5 44.5a5 5 0 0 1 4-3" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>`;
const app = { filters: { preset: 'mes_actual', platform: 'all', unit: 'all', creator: 'all', format: 'all', funnel: 'all', custom: null }, enrichedCache: null, view: 'dashboard', local: {}, filtersOpen: false };
globalThis.__app = app; // para depuración y pruebas

function buildCtx() {
  const s = store.state;
  if (!app.enrichedCache) app.enrichedCache = enrichPosts(s);
  // Referencia: última publicación; si hay datos de cuenta posteriores en el mismo mes (cierre de mes), se incluyen.
  const lp = store.lastPostDate(), ld = store.lastDataDate();
  // Si hay datos posteriores (p. ej. seguidores al 30 o la fecha de descarga del 1 del mes siguiente), el mes se cierra en su último día.
  const eom = (d) => { const [y, m] = d.split('-').map(Number); return ymd(new Date(y, m, 0)); };
  const ref = lp ? (ld && ld > lp ? (ld < eom(lp) ? ld : eom(lp)) : lp) : ld || ymd(new Date());
  const f = app.filters;
  const p = resolvePeriod(f.preset, ref, f.custom || { from: ref.slice(0, 8) + '01', to: ref });
  return { state: s, f, p, prev: previousPeriod(p), ref, enriched: app.enrichedCache, local: app.local, rerender: render, go, fresh: () => buildCtx(),
    setFilter: (k, v) => { app.filters[k] = v; saveFilters(); render(); } };
}

// ---------- Shell ----------
function shell() {
  document.body.innerHTML = `<div class="app">
    <aside class="side" id="side">
      <div class="brand"><div class="brand-mark arti">${ARTI}</div><div><b>ARTI</b><span>Dirección de Marketing</span></div></div>
      <nav class="nav" id="nav" aria-label="Secciones">${navFor(store.user.role).map((g) => { const links = g.items.map((i) => `<a href="#${i.id}" data-view="${i.id}">${ICONS[i.icon]}<span>${i.label}</span></a>`).join(''); return g.more ? `<details class="nav-more" id="navMore"><summary class="nav-group">${g.group}</summary>${links}</details>` : `${g.group ? `<div class="nav-group">${g.group}</div>` : ''}${links}`; }).join('')}</nav>
      <div class="side-foot" id="sidefoot"></div>
    </aside>
    <div class="main">
      <header class="top"><div class="top-in">
        <button class="btn ghost mobile-toggle" id="menuBtn" aria-label="Abrir menú">${ICONS.menu}</button>
        <div class="crumb" id="crumb"></div>
        <div class="top-right">
          <div class="updated" id="updated"></div>
          <span id="alerts"></span>
          <button class="btn ghost" id="helpBtn" title="Glosario y ayuda" aria-label="Glosario">${ICONS.book}</button>
          ${store.user.role === 'creador' ? '' : `<a class="btn primary" href="#importacion">${ICONS.upload}<span>Importar</span></a>`}
        </div>
      </div></header>
      <main class="wrap" id="view" tabindex="-1"></main>
    </div></div>`;
  initTooltips();
  $('#menuBtn').onclick = () => $('#side').classList.toggle('open');
  $('#helpBtn').onclick = openGlossary;
  document.addEventListener('click', (e) => { if (e.target.closest('[data-open-alerts]')) location.hash = 'comentarios'; const g = e.target.closest('[data-goplan]'); if (g) window.__plTab = g.dataset.goplan; });
  $('#nav').addEventListener('click', () => $('#side').classList.remove('open'));
}

// Barra superior: solo estado de los datos. Los filtros viven dentro de cada vista.
function renderTop() {
  const lu = store.lastUpdate(), ld = store.lastDataDate();
  $('#updated').innerHTML = `Datos hasta <b>${ld ? fmtDate(ld) : '—'}</b><br>Actualizado ${lu ? fmtDate(lu.slice(0, 10)) : '—'}`;
  $('#crumb').innerHTML = (navFor(store.user.role).flatMap((g) => g.items).find((i) => i.id === app.view)?.label) || '';
  $('#sidefoot').innerHTML = `<div><b>${esc(store.user.name)}</b> · ${store.user.role === 'admin' ? 'Administrador' : store.user.role === 'creador' ? 'Creador' : 'Analista'}</div>
    <div style="margin-top:4px">${store.mode === 'supabase' ? 'Conectado a Supabase' : store.persistent ? 'Modo local · datos en este navegador' : 'Modo local sin almacenamiento: los datos se perderán al cerrar'}</div>
    ${canRemind() ? `<button class="btn sm" id="avSet" style="margin-top:8px">${ICONS.bell} Avisos al celular</button> ` : ''}${store.mode === 'supabase' ? '<button class="btn sm" id="logout" style="margin-top:8px">Cerrar sesión</button>' : ''}`;
  $('#logout')?.addEventListener('click', signOut); $('#avSet')?.addEventListener('click', openSetup);
}

// ---------- Filtros contextuales ----------
// Aparecen dentro de la vista, solo con los valores que existen en la data cargada.
const PRESETS = [['mes_actual', 'Último mes con datos'], ['mes_anterior', 'Mes previo'], ['3m', 'Últimos 3 meses'], ['6m', 'Últimos 6 meses'], ['12m', 'Últimos 12 meses'], ['anio', 'Año en curso'], ['anio_anterior', 'Año anterior'], ['custom', 'Fechas…']];
const FILTER_KEYS = {
  calendario: ['unit', 'creator', 'funnel'], etiquetar: ['period', 'platform', 'format', 'unit'],
  contenido: ['period'], insights: ['period'], dashboard: ['period'], creadores: ['period', 'platform', 'format', 'unit', 'funnel'],
  resumen: ['period'], inteligencia: ['period', 'platform', 'unit', 'creator'],
  engagement: ['period', 'platform', 'format', 'unit', 'creator', 'funnel'], unidades: ['period', 'platform'], campanas: ['platform'],
  comunidad: ['period', 'platform', 'unit'], audiencias: ['platform', 'unit'], historicos: ['period', 'platform', 'unit'], comparador: ['period', 'platform', 'format', 'unit', 'creator', 'funnel'],
};
function filterBar(el, ctx) {
  const keys = FILTER_KEYS[app.view]; if (!keys) return;
  const s = store.state, f = app.filters;
  const has = (k) => keys.includes(k);
  const plats = Object.keys(PLATFORMS).filter((p) => s.posts.some((x) => x.platform === p) || s.accounts.some((a) => a.platform === p));
  const fmts = ['historia', 'imagen', 'carrusel', 'reel', 'video', 'tiktok'].filter((k) => s.posts.some((x) => x.format === k));
  const units = s.units.filter((u) => u.active !== false && (s.posts.some((x) => x.unit_id === u.id) || s.accounts.some((a) => a.unit_id === u.id)));
  const creators = s.creators.filter((c) => s.posts.some((x) => x.creator_id === c.id));
  const stages = Object.keys(FUNNEL).filter((k) => s.posts.some((x) => x.funnel_stage === k));
  const sel = (k, label, opts, allLabel) => (opts.length > 1 || f[k] !== 'all' ? `<div class="fsel"><label>${label}</label><select data-f="${k}"><option value="all">${allLabel}</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>` : '');
  const parts = [];
  if (has('platform')) parts.push(sel('platform', 'Plataforma', plats.map((p) => [p, PLATFORMS[p]]), 'Todas'));
  if (has('format')) parts.push(sel('format', 'Tipo', fmts.map((k) => [k, FORMATS_PL[k][0].toUpperCase() + FORMATS_PL[k].slice(1)]), 'Todos'));
  if (has('unit')) parts.push(sel('unit', 'Cuenta de', units.map((u) => [u.id, u.name]), 'UTE y facultades'));
  if (has('creator')) parts.push(sel('creator', 'Creador', [['none', 'Sin asignar'], ...creators.map((c) => [c.id, c.name])], 'Todos'));
  if (has('funnel')) parts.push(sel('funnel', 'Embudo', [...stages.map((k) => [k, FUNNEL[k]]), ['none', 'Sin etapa']], 'Todas las etapas'));
  const active = ['platform', 'format', 'unit', 'creator', 'funnel'].filter((k) => has(k) && f[k] !== 'all');
  const lbl = { platform: (v) => PLATFORMS[v], format: (v) => FORMATS_PL[v], unit: (v) => s.units.find((u) => u.id === v)?.name, creator: (v) => (v === 'none' ? 'Sin creador' : s.creators.find((c) => c.id === v)?.name), funnel: (v) => (v === 'none' ? 'Sin etapa' : FUNNEL[v]) };
  const period = has('period') ? `<div class="fsel"><label>Periodo</label><select data-f="preset">${PRESETS.map(([k, l]) => `<option value="${k}" ${f.preset === k ? 'selected' : ''}>${l}</option>`).join('')}<optgroup label="Un mes">${[...new Set([...monthCounts(ctx.enriched).keys(), ...(f.preset.startsWith('mes:') ? [f.preset.slice(4)] : [])])].map((k) => `<option value="mes:${k}" ${f.preset === `mes:${k}` ? 'selected' : ''}>${monthTitle(k)}</option>`).join('')}</optgroup></select></div>
    ${f.preset === 'custom' ? `<div class="fsel"><label>Desde</label><input type="date" id="fFrom" value="${ctx.p.from}"></div><div class="fsel"><label>Hasta</label><input type="date" id="fTo" value="${ctx.p.to}"></div>` : ''}
    <span class="fb-range">${fmtDate(ctx.p.from)} – ${fmtDate(ctx.p.to)} <span class="muted">vs ${fmtDate(ctx.prev.from)} – ${fmtDate(ctx.prev.to)}</span></span>` : '';
  const more = parts.filter(Boolean);
  const bar = document.createElement('div'); bar.className = 'fbar-wrap';
  bar.innerHTML = `<div class="fb-row">${period}${active.map((k) => `<button class="fchip" data-clear="${k}" title="Quitar filtro">${esc(lbl[k](f[k]) || '')} ✕</button>`).join('')}
    ${more.length ? `<button class="btn ghost sm fb-toggle" aria-expanded="${app.filtersOpen ? 'true' : 'false'}">${ICONS.filter || ''}<span>${app.filtersOpen ? 'Ocultar filtros' : 'Filtrar'}</span></button>` : ''}</div>
    ${more.length && app.filtersOpen ? `<div class="fb-panel">${more.join('')}</div>` : ''}`;
  const host = el.querySelector('.page-head, .hero');
  if (host) host.after(bar); else el.prepend(bar);
  bar.addEventListener('change', (e) => {
    const k = e.target.dataset.f;
    if (k) { f[k] = e.target.value; if (k === 'preset' && f.preset === 'custom' && !f.custom) f.custom = { from: ctx.p.from, to: ctx.p.to }; saveFilters(); render(); return; }
    if (e.target.id === 'fFrom' || e.target.id === 'fTo') {
      const a2 = bar.querySelector('#fFrom').value, b2 = bar.querySelector('#fTo').value;
      if (a2 && b2 && a2 <= b2) { f.custom = { from: a2, to: b2 }; saveFilters(); render(); } else toast('La fecha inicial debe ser anterior a la final.', 'err');
    }
  });
  bar.addEventListener('click', (e) => {
    const c = e.target.closest('[data-clear]'); if (c) { f[c.dataset.clear] = 'all'; saveFilters(); render(); return; }
    if (e.target.closest('.fb-toggle')) { app.filtersOpen = !app.filtersOpen; render(); }
  });
}

// ---------- Router ----------
function go(view) { location.hash = view; }
function render() {
  const id = (location.hash || '#inicio').slice(1);
  const piece = id.startsWith('listo/') ? id.slice(6) : null; // toque de un aviso al celular
  if (piece) { history.replaceState(null, '', '#planificacion'); setTimeout(() => openReady(piece, render)); }
  const rid = piece ? 'planificacion' : REDIRECT[id] || id; app.view = VIEWS[rid] ? rid : 'dashboard';
  if (store.user.role === 'creador' && !CREATOR_VIEWS.has(app.view)) app.view = 'dashboard';
  destroyCharts();
  renderTop();
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === app.view));
  if ($('#navMore') && $('#navMore a.active')) $('#navMore').open = true;
  const ctx = buildCtx();
  $('#alerts').innerHTML = alertBell(ctx);
  const cmA = document.querySelector('#nav [data-view=comentarios]');
  if (cmA) { cmA.querySelector('.nav-badge')?.remove(); const n = pendingCount(ctx); if (n) cmA.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="Publicaciones con comentarios sin gestionar">${n}</span>`); }
  const plA = document.querySelector('#nav [data-view=planificacion]');
  if (plA) { plA.querySelector('.nav-badge')?.remove(); const n = planBadge(); if (n) plA.insertAdjacentHTML('beforeend', `<span class="nav-badge" title="${store.user.role === 'creador' ? 'Piezas con cambios pedidos' : 'Piezas esperando aprobación'}">${n}</span>`); }
  // Contenedor nuevo en cada render: evita que los listeners de vistas anteriores se acumulen.
  const prevEl = $('#view'); const el = prevEl.cloneNode(false); if (!prevEl.isConnected) return; try { prevEl.replaceWith(el); } catch { return; } // un blur puede disparar otro render a mitad de camino
  const demoBanner = store.hasDemo() ? `<div class="banner demo slim">${ICONS.alert}<div><b>Datos DEMO ficticios</b> · no son resultados de UTE · <a href="#configuracion">eliminar</a></div></div>` : '';
  try {
    el.innerHTML = demoBanner + (app.view === 'dashboard' ? alertBanner(ctx) : '') + VIEWS[app.view].render(ctx);
    VIEWS[app.view].after?.(el, ctx);
    declutter(el);
    filterBar(el, ctx);
    if (app.view === 'dashboard') mountQuestions(el, ctx);
    mountSparks(el); animateCounts(el);
  } catch (e) {
    console.error(e);
    el.innerHTML = `<div class="banner warn"><b>Ocurrió un error al mostrar esta sección.</b> ${esc(e.message)}</div>`;
  }
}

// ---------- Menos texto a la vista ----------
// Descripciones largas pasan a un icono "i"; avisos se pliegan mostrando solo su título.
function declutter(el) {
  for (const p of el.querySelectorAll('.page-head > div > p')) {
    const h = p.parentElement.querySelector('h1'); if (!h) continue;
    h.insertAdjacentHTML('beforeend', ` <span class="info" tabindex="0" role="button" aria-label="Qué muestra esta sección" data-tip='${esc(JSON.stringify({ t: '', w: p.textContent.trim() }))}'>i</span>`);
    p.remove();
  }
  for (const b of el.querySelectorAll('.banner.binfo')) {
    if (b.closest('.modal')) continue;
    const txt = b.textContent.trim().replace(/\s+/g, ' '); if (!txt) continue;
    const ic = document.createElement('span'); ic.className = 'info inline-i'; ic.tabIndex = 0; ic.textContent = 'i';
    ic.setAttribute('role', 'button'); ic.setAttribute('aria-label', 'Nota'); ic.dataset.tip = JSON.stringify({ t: '', w: txt });
    const h = b.closest('.section')?.querySelector('.section-head h2') || el.querySelector('.page-head h1');
    if (h && !b.closest('form')) { h.append(' ', ic); b.remove(); }
  }
  for (const p of el.querySelectorAll('.card > p.small.muted, .card > p.muted, .section > p.muted, .card > .note')) {
    if (p.closest('.empty, form, .modal, .ai-box, .step3, .choose, .keep') || p.classList.contains('keep') || p.textContent.trim().length < 50 || p.querySelector('a, button, input, select')) continue;
    const h = p.parentElement.querySelector('h3, h2') || p.closest('.section')?.querySelector('.section-head h2');
    if (!h || h.contains(p)) continue;
    const ic = document.createElement('span'); ic.className = 'info inline-i'; ic.tabIndex = 0; ic.textContent = 'i';
    ic.setAttribute('role', 'button'); ic.dataset.tip = JSON.stringify({ t: '', w: p.textContent.trim().replace(/\s+/g, ' ') });
    h.append(' ', ic); p.remove();
  }
  for (const b of el.querySelectorAll('.banner.warn')) {
    if (b.closest('.modal')) continue;
    const bold = b.querySelector('b'); const svg = b.querySelector('svg');
    const title = bold ? bold.textContent.trim() : '';
    if (bold) bold.remove(); if (svg) svg.remove();
    const rest = b.innerHTML.trim();
    if (!title || !b.textContent.trim()) { if (svg) b.prepend(svg); if (bold) b.prepend(bold); continue; }
    const d = document.createElement('details'); d.className = b.className + ' fold';
    d.innerHTML = `<summary>${svg ? svg.outerHTML : ICONS.info}<b>${esc(title)}</b></summary><div class="more-body">${rest}</div>`;
    b.replaceWith(d);
  }
}

// ---------- Persistencia de filtros ----------
async function saveFilters() { try { await store.setMeta('filters', app.filters); } catch { /* */ } }

// ---------- Glosario ----------
function openGlossary() {
  const d = document.createElement('div'); d.className = 'overlay'; d.style.placeItems = 'stretch end'; d.style.padding = '0';
  d.innerHTML = `<aside class="drawer" role="dialog" aria-label="Glosario"><div class="row between"><h2>Glosario de métricas</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <p class="muted">Cada indicador explicado en palabras simples: qué significa, por qué importa y cómo se calcula.</p>
    <input class="input" id="gq" placeholder="Buscar un término, por ejemplo: alcance" style="margin:6px 0 14px">
    <div id="glist">${Object.entries(GLOSSARY).map(([k, g]) => `<div class="card" data-term="${esc((g.name + ' ' + g.what).toLowerCase())}" style="margin-bottom:10px"><h3>${esc(g.name)}</h3><p style="margin:6px 0">${esc(g.what)}</p><p class="small muted" style="margin:0 0 6px"><b>Por qué importa:</b> ${esc(g.why)}</p><div class="small"><b>Unidad:</b> ${esc(g.unit)}</div><div class="formula" style="margin-top:6px">${esc(g.formula)}</div>${g.platforms ? `<p class="small muted" style="margin:8px 0 0"><b>Entre plataformas:</b> ${esc(g.platforms)}</p>` : ''}</div>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="btn" id="tutAgain">Ver el tutorial inicial</button></div></aside>`;
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.remove(); });
  document.body.appendChild(d);
  $('#gq', d).oninput = (e) => { const q = e.target.value.toLowerCase(); $$('[data-term]', d).forEach((c) => { c.style.display = c.dataset.term.includes(q) ? '' : 'none'; }); };
  $('#gq', d).focus();
  $('#tutAgain', d).onclick = () => { d.remove(); tutorial(); };
}

// ---------- Tutorial inicial ----------
const TUTORIAL = [
  ['Bienvenida', 'Esta plataforma convierte los datos de Instagram, Facebook y TikTok en respuestas para la Dirección de Marketing: cuánto crecemos, qué contenido funciona, qué creadores y facultades aportan más.'],
  ['Filtros arriba', 'El periodo, la plataforma, la unidad y el creador que elija arriba se aplican a todas las secciones. Cada cifra se compara automáticamente con el periodo anterior de igual duración.'],
  ['El icono “i”', 'Pase el cursor sobre cualquier “i” para saber qué significa el indicador, por qué importa y cómo se calcula. El glosario completo está en el botón Glosario.'],
  ['“No disponible” no es cero', 'Si una plataforma no entrega un dato, verá “No disponible”. Nunca se rellena con cero ni se inventa. Un cero real se muestra como 0.'],
  ['Seguidores ≠ impacto', 'El crecimiento de seguidores y el impacto del contenido se miden por separado. Un video puede tener millones de reproducciones sin traer seguidores, y eso también es impacto.'],
  ['Cargar datos', 'En Importación de datos arrastre los reportes de Meta o TikTok (Excel o CSV). La plataforma reconoce las columnas, detecta duplicados y guarda el histórico sin borrar lo anterior.'],
];
function tutorial() {
  let i = 0;
  const m = modal('<div id="tut"></div>');
  m.el.classList.add('tutorial');
  const draw = () => {
    m.el.querySelector('#tut').innerHTML = `<div class="row between"><span class="badge">Paso ${i + 1} de ${TUTORIAL.length}</span><button class="btn ghost sm" data-close>Saltar</button></div>
      <h2 style="margin:14px 0 8px">${TUTORIAL[i][0]}</h2><p style="font-size:16px">${TUTORIAL[i][1]}</p>
      <div class="row between" style="margin-top:22px"><div class="dots">${TUTORIAL.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="row">${i ? '<button class="btn" id="tPrev">Anterior</button>' : ''}<button class="btn primary" id="tNext">${i === TUTORIAL.length - 1 ? 'Empezar' : 'Siguiente'}</button></div></div>`;
    m.el.querySelector('#tPrev')?.addEventListener('click', () => { i--; draw(); });
    m.el.querySelector('#tNext').onclick = () => { if (i === TUTORIAL.length - 1) m.close(); else { i++; draw(); } };
  };
  draw();
  store.setMeta('tutorial_seen', true);
}

// ---------- Primer uso (modo local) ----------
function firstRun() {
  return new Promise((res) => {
    const m = modal(`<div class="modal-head"><div><h2>Inteligencia digital UTE</h2><p class="muted" style="margin:6px 0 0">¿Cómo quiere empezar?</p></div></div>
      <div class="grid g2">
        <button class="card" id="optDemo" style="text-align:left;cursor:pointer"><h3>Explorar con datos DEMO</h3><p class="small muted">Datos ficticios, marcados como DEMO en toda la plataforma, para conocer cada módulo. Se pueden borrar en un clic.</p></button>
        <button class="card" id="optEmpty" style="text-align:left;cursor:pointer"><h3>Empezar con mis datos</h3><p class="small muted">Plataforma vacía. Vaya a Importación de datos y cargue sus reportes de Meta y TikTok.</p></button>
      </div>`, { onClose: () => res('empty') });
    m.el.querySelector('#optDemo').onclick = () => { res('demo'); m.close(); };
    m.el.querySelector('#optEmpty').onclick = () => { res('empty'); m.close(); };
  });
}
export async function loadDemo() {
  const d = buildDemo();
  for (const [c, rows] of Object.entries(d)) if (rows.length) await store.insert(c, rows);
}

// ---------- Login (modo Supabase) ----------
function loginScreen() {
  return new Promise((res) => {
    document.body.innerHTML = `<div class="login"><form class="card" id="lf" style="width:min(420px,100%);padding:30px">
      <div class="brand" style="padding:0 0 18px"><div class="brand-mark arti">${ARTI}</div><div><b>ARTI</b><span>Acceso para la Dirección de Marketing</span></div></div>
      <div class="form"><div class="field"><label for="em">Correo institucional</label><input class="input" id="em" type="email" autocomplete="username" required></div>
      <div class="field"><label for="pw">Contraseña</label><input class="input" id="pw" type="password" autocomplete="current-password" required></div>
      <div id="lerr" class="small" style="color:var(--down)"></div><button class="btn primary" type="submit">Ingresar</button>
      <button class="btn ghost sm" type="button" id="forgot">Olvidé mi clave</button>
      <p class="small muted">Las cuentas las crea un administrador. Si recibió una invitación, abra el enlace del correo para crear su clave.</p></div></form></div>`;
    $('#forgot').onclick = forgotPassword;
    $('#lf').onsubmit = async (e) => { e.preventDefault(); try { await signIn($('#em').value, $('#pw').value); res(); } catch (err) { $('#lerr').textContent = err.message; } };
  });
}

// Invitación o recuperación de clave: el enlace del correo trae type=invite|recovery en la URL.
const AUTH_FLOW = /type=(invite|recovery)/.test(location.hash) ? (location.hash.includes('type=recovery') ? 'recovery' : 'invite') : null;
function setPasswordScreen(kind) {
  return new Promise((res) => {
    document.body.innerHTML = `<div class="login"><form class="card" id="spf" style="width:min(420px,100%);padding:30px">
      <div class="brand" style="padding:0 0 18px"><div class="brand-mark arti">${ARTI}</div><div><b>ARTI</b><span>${kind === 'invite' ? 'Bienvenido: cree su clave' : 'Cree una clave nueva'}</span></div></div>
      <div class="form"><div class="field"><label for="np1">Clave nueva (mínimo 8 caracteres)</label><input class="input" id="np1" type="password" autocomplete="new-password" minlength="8" required></div>
      <div class="field"><label for="np2">Repita la clave</label><input class="input" id="np2" type="password" autocomplete="new-password" minlength="8" required></div>
      <div id="sperr" class="small" style="color:var(--down)"></div><button class="btn primary" type="submit">Guardar clave y entrar</button></div></form></div>`;
    $('#spf').onsubmit = async (e) => { e.preventDefault(); const a = $('#np1').value, b = $('#np2').value;
      if (a !== b) { $('#sperr').textContent = 'Las claves no coinciden.'; return; }
      const { error } = await store.supabase.auth.updateUser({ password: a, data: { must_change_password: false } });
      if (error) { $('#sperr').textContent = error.message; return; }
      history.replaceState(null, '', location.pathname + '#dashboard'); res(); };
  });
}
async function forgotPassword() {
  const email = $('#em').value.trim(); if (!email) { $('#lerr').textContent = 'Escriba su correo y vuelva a pulsar "Olvidé mi clave".'; return; }
  const { error } = await store.supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  $('#lerr').textContent = error ? error.message : 'Si el correo está registrado, le llegará un enlace para crear una clave nueva.';
}

// ---------- Inicio ----------
async function boot() {
  document.body.innerHTML = '<div class="login"><p class="muted">Cargando plataforma…</p></div>';
  const mode = await store.init();
  if (mode === 'supabase' && AUTH_FLOW && (await loadProfile())) await setPasswordScreen(AUTH_FLOW);
  if (mode === 'supabase' && !(await loadProfile())) await loginScreen();
  // Clave temporal puesta por un administrador: se crea una propia antes de entrar.
  if (mode === 'supabase' && (await store.supabase.auth.getSession()).data.session?.user?.user_metadata?.must_change_password) await setPasswordScreen('recovery');
  try { await store.load(); } catch (e) {
    document.body.innerHTML = `<div class="login"><div class="card" style="max-width:520px"><h2>No se pudo cargar la información</h2><p>${esc(e.message)}</p><p class="small muted">Revise la URL y la clave pública en js/config.js y que el esquema SQL esté creado.</p></div></div>`; return;
  }
  await initAvisos().catch(() => {});
  const saved = await store.getMeta('filters'); if (saved) Object.assign(app.filters, saved);
  app.filters.format ??= 'all'; app.filters.funnel ??= 'all';
  await loadDashSel(app.local);
  shell();
  store.onChange(() => { app.enrichedCache = null; });
  if (mode === 'local' && !store.state.posts.length && !store.state.account_snapshots.length && !(await store.getMeta('first_run_done'))) {
    const choice = await firstRun();
    await store.setMeta('first_run_done', true);
    if (choice === 'demo') { await loadDemo(); toast('Datos DEMO cargados. Están marcados como ficticios.', 'ok'); }
  }
  addEventListener('hashchange', () => { render(); $('#view').focus({ preventScroll: true }); scrollTo(0, 0); });
  render();
  watchVersion({ busy: () => !!document.querySelector('.overlay') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || ''), notify: (reload) => {
    const b = document.createElement('div'); b.className = 'newver'; b.setAttribute('role', 'status'); b.innerHTML = '<span><b>Hay una versión nueva de ARTI.</b> Guarde lo que esté haciendo y actualice.</span><button class="btn primary sm" type="button">Actualizar</button>';
    b.querySelector('button').onclick = () => reload(); document.body.appendChild(b);
  } });
}
boot();
export { render };
