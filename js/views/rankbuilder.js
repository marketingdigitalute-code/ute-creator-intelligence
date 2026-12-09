// Generador de rankings: primero se elige QUÉ comparar (cuentas, facultades, tipos, creadores, plataformas,
// etapas o publicaciones), luego los parámetros. Rankings guardados en este navegador (localStorage).
import { esc, fmt, fmtDate, isNum, platBadge, thumb, ICONS, toast } from '../ui/components.js';
import { median, accountGrowth } from '../core/metrics.js';
import { FORMATS, FUNNEL, PLATFORMS, FORMAT_COLOR, FORMAT_SHORT, snapsByAccount } from '../core/analytics.js';
import { creatorName, accountOf, unitName, openLink } from './shared.js';

const LS = 'uteci.rankings.v2';
// [etiqueta, formato, getter por publicación]
export const METRICS = {
  idx: ['Rendimiento vs su promedio', 'dec', (x) => x.idx], shares: ['Compartidos y envíos', 'int', (x) => x.m.shares], saves: ['Guardados', 'int', (x) => x.m.saves],
  avg_watch_s: ['Segundos vistos (promedio)', 'sec', (x) => x.m.avg_watch_s], completion_rate: ['Finalización de video', 'pct', (x) => x.m.completion_rate],
  total_watch_s: ['Tiempo total visto', 'hours', (x) => x.m.total_watch_s], comments: ['Comentarios', 'int', (x) => x.m.comments], likes: ['Me gusta', 'int', (x) => x.m.likes],
  reach: ['Alcance', 'int', (x) => x.m.reach], views: ['Reproducciones', 'int', (x) => x.m.views], interactions: ['Interacciones', 'int', (x) => x.interactions],
  er: ['Engagement por alcance', 'pct', (x) => x.er], profile_visits: ['Visitas al perfil (por publicación)', 'int', (x) => x.m.profile_visits], follows: ['Seguidores ganados por la publicación', 'int', (x) => x.m.follows],
  clicks: ['Clics', 'int', (x) => x.m.clicks], count: ['Número de publicaciones', 'int', () => 1],
};
// Métricas de la cuenta (seguidores): solo tienen sentido para cuentas, facultades y plataformas.
const ACC_METRICS = { a_end: ['Seguidores al cierre', 'int'], a_net: ['Crecimiento neto de seguidores', 'int'], a_pct: ['Crecimiento % de seguidores', 'pct'], a_visits: ['Visitas al perfil (cuenta)', 'int'] };
const RATIO = new Set(['idx', 'er', 'completion_rate', 'avg_watch_s']); // no se suman
const DIMS = {
  unit: ['Facultades', 'building', 'Suma las cuentas IG, FB y TikTok de cada facultad'], account: ['Cuentas', 'users', 'Cada cuenta oficial por separado'],
  format: ['Tipos de publicación', 'play', 'Post vs reel vs historia vs carrusel…'], creator: ['Creadores', 'star', 'Las personas que hicieron las publicaciones'],
  platform: ['Plataformas', 'globe', 'Instagram vs Facebook vs TikTok'], funnel: ['Etapas del embudo', 'flag', 'Reconocimiento, consideración…'], post: ['Publicaciones', 'trophy', 'Una por una'],
};
const ACC_DIMS = new Set(['unit', 'account', 'platform']);
const AGG = { med: 'Mediana (lo típico)', avg: 'Promedio', sum: 'Total' };
const CMP = { none: 'Sin comparar', cuenta: 'vs su promedio', anterior: 'vs periodo anterior' };
const SCOPE = { all: 'UTE oficial y facultades', fac: 'Solo facultades y unidades', ute: 'Solo UTE oficial' };
const DEF = { dim: 'unit', metric: 'idx', agg: 'med', cmp: 'none', order: 'desc', n: 10, min: 3, plat: 'all', types: [], scope: 'fac', cols: ['reach', 'views', 'shares'] };

const keyOf = { creator: (x) => x.creator_id || null, account: (x) => x.account_id, unit: (x) => x.unit_id, format: (x) => x.format, funnel: (x) => x.funnel_stage || null, platform: (x) => x.platform };
const loadSaved = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } };
const save = (arr) => { try { localStorage.setItem(LS, JSON.stringify(arr)); } catch { /* sin almacenamiento */ } };
const isAcc = (m) => m in ACC_METRICS;
const metricLabel = (m) => (isAcc(m) ? ACC_METRICS[m][0] : METRICS[m][0]);
const metricKind = (m) => (isAcc(m) ? ACC_METRICS[m][1] : METRICS[m][1]);

function plainLabel(dim, k, s) {
  if (dim === 'creator') return creatorName(s, k);
  if (dim === 'account') { const a = accountOf(s, k); return a ? `${PLATFORMS[a.platform]} · ${a.handle}` : k; }
  if (dim === 'unit') return unitName(s, k).replace(' (DEMO)', '');
  if (dim === 'format') return FORMATS[k] || k;
  if (dim === 'funnel') return FUNNEL[k] || k;
  if (dim === 'platform') return PLATFORMS[k] || k;
  return k;
}
function labelOf(dim, k, s) {
  if (dim === 'account') { const a = accountOf(s, k); return a ? `${platBadge(a.platform)} ${esc(a.handle)} <span class="small muted">${esc(unitName(s, a.unit_id).replace(' (DEMO)', ''))}</span>` : esc(k); }
  if (dim === 'format') return `<span class="ftype sm" style="--fc:${FORMAT_COLOR[k]}"><span class="ft">${FORMAT_SHORT[k] || '·'}</span>${esc(FORMATS[k] || k)}</span>`;
  if (dim === 'platform') return platBadge(k);
  return esc(plainLabel(dim, k, s));
}

/** Aplica los parámetros propios del ranking (plataforma, tipos, alcance de cuentas). */
function scopeOk(s, cfg, accountId, unitId) {
  if (cfg.scope === 'all') return true;
  const u = s.units.find((x) => x.id === (unitId ?? accountOf(s, accountId)?.unit_id));
  const inst = u?.type === 'institucional';
  return cfg.scope === 'ute' ? inst : !inst;
}
function scopePosts(s, posts, cfg) {
  return posts.filter((x) => (cfg.plat === 'all' || x.platform === cfg.plat) && (!cfg.types.length || cfg.types.includes(x.format)) && scopeOk(s, cfg, x.account_id, x.unit_id));
}
function aggregate(xs, metric, agg) {
  if (metric === 'count') return xs.length;
  const vals = xs.map(METRICS[metric][2]).filter(isNum);
  if (!vals.length) return null;
  if (agg === 'sum') return vals.reduce((a, b) => a + b, 0);
  if (agg === 'avg') return vals.reduce((a, b) => a + b, 0) / vals.length;
  return median(vals);
}
function postGroups(posts, cfg, agg) {
  const g = new Map();
  for (const x of posts) { const k = keyOf[cfg.dim](x); if (k == null) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
  return [...g.entries()].filter(([, xs]) => xs.length >= cfg.min).map(([k, xs]) => ({ k, n: xs.length, v: aggregate(xs, cfg.metric, agg), idx: median(xs.map((x) => x.idx).filter(isNum)) }));
}
function accountGroups(s, cfg, p) {
  const snaps = snapsByAccount(s);
  const accs = s.accounts.filter((a) => (cfg.plat === 'all' || a.platform === cfg.plat) && scopeOk(s, cfg, a.id, a.unit_id));
  const g = new Map();
  for (const a of accs) {
    const k = cfg.dim === 'account' ? a.id : cfg.dim === 'unit' ? a.unit_id : a.platform; if (k == null) continue;
    if (!g.has(k)) g.set(k, []); g.get(k).push(accountGrowth(snaps.get(a.id) || [], p));
  }
  return [...g.entries()].map(([k, rows]) => {
    const both = rows.filter((r) => isNum(r.start) && isNum(r.end));
    const start = both.reduce((t, r) => t + r.start, 0), end = both.reduce((t, r) => t + r.end, 0);
    const ends = rows.filter((r) => isNum(r.end));
    const nets = rows.filter((r) => isNum(r.net)); const vis = rows.filter((r) => isNum(r.profile_visits));
    const v = cfg.metric === 'a_end' ? (ends.length ? ends.reduce((t, r) => t + r.end, 0) : null)
      : cfg.metric === 'a_net' ? (nets.length ? nets.reduce((t, r) => t + r.net, 0) : null)
      : cfg.metric === 'a_pct' ? (both.length && start > 0 ? ((end - start) / start) * 100 : null)
      : (vis.length ? vis.reduce((t, r) => t + r.profile_visits, 0) : null);
    return { k, n: rows.length, v, accounts: true };
  });
}

export function computeRanking(cfg, ctx, posts, prevPosts) {
  const s = ctx.state;
  const kind = metricKind(cfg.metric);
  const dir = cfg.order === 'asc' ? 1 : -1;
  const ps = scopePosts(s, posts, cfg);
  if (cfg.dim === 'post') {
    const get = METRICS[cfg.metric][2];
    return { kind, rows: ps.filter((x) => isNum(get(x))).sort((a, b) => dir * (get(a) - get(b))).slice(0, cfg.n).map((x) => ({ post: x, v: get(x), idx: x.idx })), n: ps.length };
  }
  const agg = RATIO.has(cfg.metric) && cfg.agg === 'sum' ? 'med' : cfg.agg;
  let rows = isAcc(cfg.metric) ? accountGroups(s, cfg, ctx.p) : postGroups(ps, cfg, agg);
  rows = rows.filter((r) => isNum(r.v)).sort((a, b) => dir * (a.v - b.v)).slice(0, cfg.n);
  if (cfg.cmp === 'anterior') {
    const prev = new Map((isAcc(cfg.metric) ? accountGroups(s, cfg, ctx.prev) : postGroups(scopePosts(s, prevPosts, cfg), { ...cfg, min: 1 }, agg)).map((r) => [r.k, r.v]));
    rows.forEach((r) => { r.prev = prev.get(r.k) ?? null; });
  }
  return { kind, rows, agg, n: ps.length };
}

/** Valores de las columnas adicionales elegidas por el usuario, para cada fila del ranking. */
function addColumns(cfg, ctx, posts, rows, agg) {
  const cols = (cfg.cols || []).filter((c) => c !== cfg.metric && (cfg.dim === 'post' ? !isAcc(c) : !isAcc(c) || ACC_DIMS.has(cfg.dim)));
  if (cfg.dim === 'post') { rows.forEach((r) => { r.cols = Object.fromEntries(cols.map((c) => [c, METRICS[c][2](r.post)])); }); return cols; }
  const ps = scopePosts(ctx.state, posts, cfg);
  const g = new Map(); for (const x of ps) { const k = keyOf[cfg.dim](x); if (k == null) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
  const accMaps = {};
  for (const c of cols.filter(isAcc)) accMaps[c] = new Map(accountGroups(ctx.state, { ...cfg, metric: c }, ctx.p).map((r) => [r.k, r.v]));
  rows.forEach((r) => { r.cols = Object.fromEntries(cols.map((c) => [c, isAcc(c) ? accMaps[c].get(r.k) ?? null : aggregate(g.get(r.k) || [], c, RATIO.has(c) && agg === 'sum' ? 'med' : agg)])); });
  return cols;
}

const sel = (id, opts, v) => `<select class="input sm" data-rb="${id}">${Object.entries(opts).map(([k, l]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const selGrouped = (id, groups, v) => `<select class="input sm" data-rb="${id}">${groups.map(([g, opts]) => `<optgroup label="${esc(g)}">${Object.entries(opts).map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>`).join('')}</select>`;

const PRESETS = [
  ['Facultades por impacto', { dim: 'unit', metric: 'idx' }],
  ['Facultades por crecimiento', { dim: 'unit', metric: 'a_pct', cmp: 'anterior' }],
  ['Post vs reel vs historia', { dim: 'format', metric: 'idx', types: ['imagen', 'reel', 'historia'], scope: 'all' }],
  ['Cuentas que más crecen', { dim: 'account', metric: 'a_pct', cmp: 'anterior', scope: 'all' }],
  ['Tipos más compartidos', { dim: 'format', metric: 'shares', scope: 'all' }],
  ['Creadores', { dim: 'creator', metric: 'idx', cmp: 'anterior', scope: 'all' }],
  ['Top publicaciones', { dim: 'post', metric: 'shares', cmp: 'cuenta', scope: 'all' }],
];

export function renderBuilder(ctx, posts, prevPosts) {
  const s = ctx.state;
  const cfg = ctx.local.rb ??= { ...DEF };
  if (!ACC_DIMS.has(cfg.dim) && isAcc(cfg.metric)) cfg.metric = 'idx';
  if (cfg.dim === 'post' && cfg.cmp === 'anterior') cfg.cmp = 'cuenta';
  if (cfg.dim === 'post' && cfg.metric === 'count') cfg.metric = 'idx';
  if (isAcc(cfg.metric) && cfg.cmp === 'cuenta') cfg.cmp = 'none';
  const saved = loadSaved();
  cfg.cols ??= [...DEF.cols];
  const { kind, rows, agg, n } = computeRanking(cfg, ctx, posts, prevPosts);
  const extra = addColumns(cfg, ctx, posts, rows, agg || 'med');
  const vsP = (v) => (isNum(v) ? `${v >= 1 ? '+' : '−'}${fmt(Math.abs((v - 1) * 100), 'int')} %` : '—');
  const colCell = (c, v) => `<td class="r">${isNum(v) ? (c === 'idx' ? vsP(v) : fmt(v, metricKind(c))) : '<span class="na">—</span>'}</td>`;
  ctx.local._rbChart = cfg.dim === 'post' ? null : rows.map((r) => ({ l: plainLabel(cfg.dim, r.k, s), v: r.v, c: cfg.dim === 'format' ? FORMAT_COLOR[r.k] : null }));
  const isPost = cfg.dim === 'post', acc = isAcc(cfg.metric);
  const max = Math.max(...rows.map((r) => Math.abs(r.v)), 0) || 1;
  const cmpCell = (r) => {
    if (cfg.cmp === 'cuenta') return `<td class="r">${isNum(r.idx) ? `<b class="${r.idx >= 1.3 ? 'up' : r.idx <= 0.7 ? 'down' : ''}">${vsP(r.idx)}</b>` : '—'}</td>`;
    if (cfg.cmp === 'anterior') return `<td class="r">${isNum(r.prev) && r.prev ? `<b class="${r.v >= r.prev ? 'up' : 'down'}">${r.v >= r.prev ? '+' : ''}${fmt(((r.v - r.prev) / Math.abs(r.prev)) * 100, 'dec')} %</b>` : '<span class="muted">sin dato</span>'}</td>`;
    return '';
  };
  const cmpHead = cfg.cmp === 'cuenta' ? '<th class="r">vs su cuenta</th>' : cfg.cmp === 'anterior' ? '<th class="r">vs periodo anterior</th>' : '';
  const body = rows.map((r, i) => `<tr ${isPost ? `data-post="${esc(r.post.id)}" style="cursor:pointer"` : ''}><td class="rb-n">${i + 1}</td>
    <td>${isPost ? `<div class="rb-post">${thumb(r.post)}<div><b>${esc(r.post.title)}</b><div class="rank-sub">${platBadge(r.post.platform)} <span>${esc(FORMATS[r.post.format] || '')}</span><span>· ${fmtDate(r.post.published_at)}</span><span>· ${esc(creatorName(s, r.post.creator_id))}</span></div></div>${openLink(r.post)}</div>` : `${labelOf(cfg.dim, r.k, s)} <span class="small muted">· ${r.n} ${r.accounts ? 'cuenta(s)' : 'publ.'}</span>`}</td>
    <td class="rb-bar"><div><i style="width:${Math.round((Math.abs(r.v) / max) * 100)}%;${cfg.dim === 'format' ? `background:${FORMAT_COLOR[r.k]}` : ''}"></i></div><b>${cfg.metric === 'idx' ? vsP(r.v) : fmt(r.v, kind)}${cfg.metric === 'idx' ? '' : ''}</b></td>${cmpCell(r)}${extra.map((c) => colCell(c, r.cols?.[c])).join('')}</tr>`).join('');
  const typesAvail = Object.keys(FORMATS).filter((k) => posts.some((x) => x.format === k));
  const metricGroups = [['De las publicaciones', Object.fromEntries(Object.entries(METRICS).filter(([k]) => !(isPost && k === 'count')).map(([k, v]) => [k, v[0]]))]];
  if (ACC_DIMS.has(cfg.dim)) metricGroups.push(['De la cuenta (seguidores)', Object.fromEntries(Object.entries(ACC_METRICS).map(([k, v]) => [k, v[0]]))]);
  const cmpOpts = isPost ? { none: CMP.none, cuenta: CMP.cuenta } : acc ? { none: CMP.none, anterior: CMP.anterior } : CMP;
  const QUICK_M = ['idx', 'reach', 'views', 'avg_watch_s', 'shares', 'saves', ...(ACC_DIMS.has(cfg.dim) ? ['a_pct'] : [])];
  const sentence = `Top ${cfg.n} de <b>${DIMS[cfg.dim][0].toLowerCase()}</b> por <b>${esc(metricLabel(cfg.metric).toLowerCase())}</b>${isPost || acc || cfg.metric === 'count' ? '' : ` (${AGG[agg].replace(' (lo típico)', '').toLowerCase()})`}${cfg.plat !== 'all' ? ` · solo ${PLATFORMS[cfg.plat]}` : ''}${cfg.scope !== 'all' ? ` · ${SCOPE[cfg.scope].toLowerCase()}` : ''}${cfg.types.length ? ` · solo ${cfg.types.map((t) => FORMATS[t]).join(', ')}` : ''}${cfg.cmp !== 'none' ? ` · ${CMP[cfg.cmp]}` : ''}${cfg.order === 'asc' ? ' · de menor a mayor' : ''}.`;
  return `<div class="rb">
    <div class="rb-step"><span class="rb-n1">1</span><b>¿Qué quiere comparar?</b></div>
    <div class="rb-what">${Object.entries(DIMS).map(([k, [l, ic]]) => `<button class="rb-dim ${cfg.dim === k ? 'on' : ''}" data-rbdim="${k}">${ICONS[ic] || ''}<b>${l}</b></button>`).join('')}</div>
    <div class="rb-step"><span class="rb-n1">2</span><b>¿Según qué?</b></div>
    <div class="rb-quick">${QUICK_M.map((k) => `<button class="qchip ${cfg.metric === k ? 'on' : ''}" data-rbm="${k}">${esc(metricLabel(k).replace(' vs su promedio', ''))}</button>`).join('')}
      <label class="rb-more-m">Otra: ${selGrouped('metric', metricGroups, cfg.metric)}</label></div>
    <div class="card">
      <div class="row between rb-head"><p class="rb-sentence">${sentence}</p>
        <div class="row"><button class="btn sm ${ctx.local.rbOpen ? 'on' : ''}" id="rbToggle">${ICONS.filter}<span>${ctx.local.rbOpen ? 'Ocultar ajustes' : 'Ajustar'}</span></button><button class="btn sm" id="rbSave">${ICONS.star}<span>Guardar</span></button></div></div>
      ${ctx.local.rbOpen ? `<div class="rb-adv">
        <div class="rb-menu">
          ${isPost || acc || cfg.metric === 'count' ? '' : `<label>Cálculo ${sel('agg', RATIO.has(cfg.metric) ? { med: AGG.med, avg: AGG.avg } : AGG, agg)}</label>`}
          ${isPost || acc ? '' : `<label>Mín. publicaciones ${sel('min', { 1: '1', 3: '3', 5: '5', 10: '10' }, cfg.min)}</label>`}
          <label>Comparar ${sel('cmp', cmpOpts, cfg.cmp)}</label>
          <label>Orden ${sel('order', { desc: 'Mayor a menor', asc: 'Menor a mayor' }, cfg.order)}</label>
          <label>Mostrar ${sel('n', { 5: 'Top 5', 10: 'Top 10', 20: 'Top 20', 50: 'Top 50' }, cfg.n)}</label>
        </div>
        <div class="rb-menu rb-params">
          <div class="seg" aria-label="Plataforma">${[['all', 'Todas'], ...Object.entries(PLATFORMS)].map(([k, l]) => `<button data-rbplat="${k}" class="${cfg.plat === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          <label>Cuentas ${sel('scope', SCOPE, cfg.scope)}</label>
          ${acc ? '' : `<div class="ftypes"><span class="small muted">Incluir:</span>${typesAvail.map((k) => `<button class="ftype ${cfg.types.length && !cfg.types.includes(k) ? 'off' : ''}" data-rbtype="${k}" style="--fc:${FORMAT_COLOR[k]}"><span class="ft">${FORMAT_SHORT[k]}</span>${FORMATS[k]}</button>`).join('')}${cfg.types.length ? '<button class="btn ghost sm" data-rbtype="__all">Todos</button>' : ''}</div>`}
        </div>
        <details class="rb-cols" ${ctx.local.rbColsOpen ? 'open' : ''}><summary>Columnas de la tabla (${extra.length + 1})</summary><div class="rb-colgrid">${[...Object.keys(METRICS).filter((k) => !(isPost && k === 'count')), ...(ACC_DIMS.has(cfg.dim) ? Object.keys(ACC_METRICS) : [])].map((k) => `<label class="rb-col ${k === cfg.metric ? 'main' : ''}"><input type="checkbox" data-rbcol="${k}" ${k === cfg.metric || cfg.cols.includes(k) ? 'checked' : ''} ${k === cfg.metric ? 'disabled' : ''}>${esc(metricLabel(k))}</label>`).join('')}</div>
          <div class="row" style="margin-top:8px"><button class="btn ghost sm" data-rbcolset="video">Solo video (tiempos)</button><button class="btn ghost sm" data-rbcolset="impact">Impacto</button><button class="btn ghost sm" data-rbcolset="all">Todas</button><button class="btn ghost sm" data-rbcolset="none">Ninguna</button></div></details>
        <div class="rb-saved"><span class="small muted">Sugeridos:</span>${PRESETS.map(([l], i) => `<button class="qchip" data-rbp="${i}">${l}</button>`).join('')}</div>
      </div>` : ''}
      ${saved.length ? `<div class="rb-saved"><span class="small muted">Mis rankings:</span>${saved.map((r, i) => `<span class="qchip mine"><button data-rbl="${i}">${esc(r.name)}</button><button class="x" data-rbd="${i}" aria-label="Borrar">×</button></span>`).join('')}</div>` : ''}
      ${rows.length ? `${!isPost && rows.length > 1 ? `<div class="chart" style="height:${Math.min(380, 60 + rows.length * 30)}px"><canvas id="rbChart"></canvas></div>` : ''}
        <div class="rb-scroll"><table class="rb-table"><thead><tr><th>#</th><th>${DIMS[cfg.dim][0]}</th><th class="sorted" data-rbsort="${cfg.metric}" title="Clic para invertir el orden">${esc(metricLabel(cfg.metric))} ${cfg.order === 'asc' ? '▲' : '▼'}</th>${cmpHead}${extra.map((c) => `<th class="r sortable" data-rbsort="${c}" title="Ordenar por esta columna">${esc(metricLabel(c))}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>
        <p class="small muted">Clic en el título de una columna para ordenar por ella.</p>`
      : `<p class="muted">Sin resultados con estos parámetros${!acc && n ? ` (hay ${n} publicaciones, pero ningún grupo llega al mínimo o no tiene este dato)` : ''}. Pruebe otra métrica o abra "Ajustar".</p>`}
      ${!isPost && !acc && agg === 'sum' ? '<p class="small muted">Los totales favorecen a quien publica más. Para comparar calidad use la mediana.</p>' : ''}
  </div></div>`;
}

export function bindBuilder(el, ctx, barChart) {
  const box = el.querySelector('.rb'); if (!box) return;
  const cv = box.querySelector('#rbChart');
  if (cv && ctx.local._rbChart && barChart) {
    const d = ctx.local._rbChart; const k = metricKind(ctx.local.rb.metric);
    barChart(cv, d.map((x) => x.l), [{ label: metricLabel(ctx.local.rb.metric), data: d.map((x) => x.v), backgroundColor: d.map((x, i) => x.c || ['#0F4495', '#E8561E', '#2F7D5B', '#8E5BB5', '#D6457A', '#5B8DD6'][i % 6]) }], { horizontal: true, kind: k === 'sec' || k === 'hours' ? 'int' : k });
  }
  box.querySelector('.rb-cols')?.addEventListener('toggle', (e) => { ctx.local.rbColsOpen = e.target.open; });
  box.addEventListener('change', (e) => {
    const c = e.target.dataset.rbcol; if (c) { const cur = ctx.local.rb.cols || []; ctx.local.rb.cols = e.target.checked ? [...cur, c] : cur.filter((x) => x !== c); ctx.local.rbColsOpen = true; ctx.rerender(); return; }
  });
  box.addEventListener('change', (e) => { const k = e.target.dataset.rb; if (!k) return; const v = e.target.value; ctx.local.rb[k] = ['n', 'min'].includes(k) ? Number(v) : v; ctx.rerender(); });
  box.addEventListener('click', (e) => {
    const t = (q) => e.target.closest(q);
    let b;
    if ((b = t('[data-rbdim]'))) { const d = b.dataset.rbdim; ctx.local.rb.dim = d; ctx.local.rb.scope = d === 'unit' ? 'fac' : 'all'; ctx.rerender(); return; }
    if ((b = t('[data-rbm]'))) { ctx.local.rb.metric = b.dataset.rbm; ctx.local.rb.order = 'desc'; ctx.rerender(); return; }
    if (t('#rbToggle')) { ctx.local.rbOpen = !ctx.local.rbOpen; ctx.rerender(); return; }
    if ((b = t('[data-rbsort]'))) { const m = b.dataset.rbsort; const r = ctx.local.rb; if (r.metric === m) r.order = r.order === 'asc' ? 'desc' : 'asc'; else { r.cols = [...new Set([r.metric, ...(r.cols || [])])].filter((x) => x !== m); r.metric = m; r.order = 'desc'; } ctx.rerender(); return; }
    if ((b = t('[data-rbcolset]'))) { const sets = { video: ['views', 'avg_watch_s', 'total_watch_s', 'completion_rate', 'reach'], impact: ['idx', 'shares', 'saves', 'comments', 'likes', 'reach'], all: Object.keys(METRICS).concat(ACC_DIMS.has(ctx.local.rb.dim) ? Object.keys(ACC_METRICS) : []), none: [] }; ctx.local.rb.cols = sets[b.dataset.rbcolset]; ctx.local.rbColsOpen = true; ctx.rerender(); return; }
    if ((b = t('[data-rbplat]'))) { ctx.local.rb.plat = b.dataset.rbplat; ctx.rerender(); return; }
    if ((b = t('[data-rbtype]'))) {
      const k = b.dataset.rbtype, all = [...box.querySelectorAll('[data-rbtype]')].map((x) => x.dataset.rbtype).filter((x) => x !== '__all');
      let cur = ctx.local.rb.types.length ? [...ctx.local.rb.types] : [...all];
      if (k === '__all') cur = []; else cur = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
      ctx.local.rb.types = cur.length === all.length || !cur.length ? [] : cur; ctx.rerender(); return;
    }
    if ((b = t('[data-rbp]'))) { ctx.local.rb = { ...DEF, ...PRESETS[+b.dataset.rbp][1] }; ctx.rerender(); return; }
    if ((b = t('[data-rbl]'))) { ctx.local.rb = { ...DEF, ...loadSaved()[+b.dataset.rbl] }; ctx.rerender(); return; }
    if ((b = t('[data-rbd]'))) { const arr = loadSaved(); arr.splice(+b.dataset.rbd, 1); save(arr); ctx.rerender(); return; }
    if (t('#rbSave')) {
      const c = ctx.local.rb;
      const extra = [c.plat !== 'all' ? PLATFORMS[c.plat] : '', c.types.length ? c.types.map((x) => FORMATS[x]).join('/') : '', c.scope !== 'all' ? SCOPE[c.scope] : ''].filter(Boolean).join(', ');
      const name = `${DIMS[c.dim][0]} · ${metricLabel(c.metric)}${extra ? ` (${extra})` : ''}`;
      const arr = loadSaved().filter((r) => r.name !== name); arr.push({ ...c, name }); save(arr); toast(`Guardado: ${name}`); ctx.rerender();
    }
  });
}
