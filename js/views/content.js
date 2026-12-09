// Rankings: (1) comparar publicaciones o tipos de publicación entre sí; (2) comparar cuentas y facultades (generador).
import { esc, isNum, fmt, fmtDate, platBadge, thumb, empty } from '../ui/components.js';
import { barChart } from '../ui/charts.js';
import { filterPosts, FORMATS, PLATFORMS } from '../core/analytics.js';
import { median } from '../core/metrics.js';
import { pageHead, bindPostClicks, accountOf, comparePosts } from './shared.js';
import { renderBuilder, bindBuilder } from './rankbuilder.js';
import { topBoard, bindTopBoard } from './tops.js';

const ALL = { platform: 'all', unit: 'all', creator: 'all', format: 'all', funnel: 'all' };
const METRICS = {
  idx: ['Rendimiento vs su promedio', (x) => x.idx, 'vs'],
  reach: ['Alcance', (x) => x.m.reach, 'int'],
  interactions: ['Interacciones', (x) => x.interactions, 'int'],
  er: ['Engagement', (x) => x.er, 'pct2'],
  saves: ['Guardados', (x) => x.m.saves, 'int'],
  shares: ['Compartidos', (x) => x.m.shares, 'int'],
  views: ['Reproducciones', (x) => x.m.views, 'int'],
};
const vsTxt = (v) => (isNum(v) ? `${v >= 1 ? '+' : '−'}${fmt(Math.abs((v - 1) * 100), 'int')} %` : '—');
const show = (v, kind) => (!isNum(v) ? '—' : kind === 'vs' ? vsTxt(v) : fmt(v, kind));
const opts = (o, cur) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');

function sideSel(L, s, ctx) {
  return `<div class="cmp-side cmp-${s}"><span class="cmp-tag">${s.toUpperCase()}</span>
    <label class="dpk"><span>Tipo</span><select data-cf="${s}">${opts({ all: 'Todos', ...FORMATS }, L[`cf${s}`])}</select></label>
    <label class="dpk"><span>Red social</span><select data-cp="${s}">${opts({ all: 'Todas', ...PLATFORMS }, L[`cp${s}`])}</select></label></div>`;
}

function compareView(ctx) {
  const L = ctx.local;
  L.cfa ??= 'reel'; L.cfb ??= 'imagen'; L.cpa ??= 'all'; L.cpb ??= 'all'; L.cm ??= 'idx'; L.cu ??= 'all'; L.picks ??= [];
  const units = (ctx.state.units || []);
  const base = filterPosts(ctx.enriched, ALL, ctx.p).filter((x) => L.cu === 'all' || x.unit_id === L.cu);
  const inSide = (s) => (x) => (L[`cf${s}`] === 'all' || x.format === L[`cf${s}`]) && (L[`cp${s}`] === 'all' || x.platform === L[`cp${s}`]);
  const [label, get, kind] = METRICS[L.cm];
  const A = base.filter(inSide('a')), B = base.filter(inSide('b'));
  const medOf = (xs) => { const v = xs.map(get).filter(isNum); return v.length ? median(v) : null; };
  const ma = medOf(A), mb = medOf(B);
  const name = (s) => `${L[`cf${s}`] === 'all' ? 'Todos' : FORMATS[L[`cf${s}`]]}${L[`cp${s}`] === 'all' ? '' : ` · ${PLATFORMS[L[`cp${s}`]]}`}`;
  const win = isNum(ma) && isNum(mb) && ma !== mb ? (ma > mb ? 'a' : 'b') : '';
  const gap = !win ? null : kind === 'vs' ? Math.abs(ma - mb) * 100 : Math.min(ma, mb) > 0 ? (Math.max(ma, mb) / Math.min(ma, mb) - 1) * 100 : null;
  const big = (s, xs, m) => `<div class="cmp-res ${win === s ? 'won' : ''}"><span class="cmp-tag">${s.toUpperCase()}</span><small>${esc(name(s))}</small><b>${show(m, kind)}</b><em>${xs.length} publicaciones · valor típico</em>${win === s ? '<i class="cmp-win">Gana</i>' : ''}</div>`;
  const ids = new Set([...A, ...B].map((x) => x.id));
  const list = base.filter((x) => ids.has(x.id) && isNum(get(x))).sort((a, b) => get(b) - get(a));
  const sideOf = (x) => (inSide('a')(x) && inSide('b')(x) ? 'A/B' : inSide('a')(x) ? 'A' : 'B');
  const unitOpts = `<option value="all">Toda la UTE</option>${units.map((u) => `<option value="${esc(u.id)}" ${u.id === L.cu ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}`;
  return `<div class="card cmp-pick">
      ${sideSel(L, 'a', ctx)}<div class="cmp-vs">vs</div>${sideSel(L, 'b', ctx)}
      <div class="cmp-opts"><label class="dpk"><span>Medir por</span><select id="cm">${opts(Object.fromEntries(Object.entries(METRICS).map(([k, v]) => [k, v[0]])), L.cm)}</select></label>
      <label class="dpk"><span>Facultad</span><select id="cu">${unitOpts}</select></label></div>
    </div>
    <div class="cmp-sum">${big('a', A, ma)}<div class="cmp-mid">${win ? `<b>${win.toUpperCase()}</b> ${kind === 'vs' ? `supera a ${win === 'a' ? 'B' : 'A'} por <b class="up">${fmt(gap, 'int')} puntos</b>` : isNum(gap) ? `rinde <b class="up">+${fmt(gap, 'int')} %</b> más en ${esc(label.toLowerCase())}` : 'rinde más'}` : (A.length && B.length ? 'Empate' : 'Falta un grupo con publicaciones')}</div>${big('b', B, mb)}</div>
    ${(A.length < 3 || B.length < 3) && A.length + B.length ? '<p class="cmp-warn">Pocas publicaciones en un grupo: el resultado puede cambiar mucho.</p>' : ''}
    ${L.cm !== 'idx' && L.cpa !== L.cpb ? '<p class="cmp-warn">Está comparando redes distintas. Para eso use "Rendimiento vs su promedio", que es justo entre cuentas grandes y pequeñas.</p>' : ''}
    <div id="cmpOut"></div>
    <section class="card cmp-list"><div class="cmp-lh"><h3>Publicaciones ordenadas por ${esc(label.toLowerCase())}</h3><span>${L.picks.length === 1 ? 'Elija otra para comparar' : 'Marque 2 para compararlas'}</span></div>
      ${list.length ? `<table class="ctab"><thead><tr><th>#</th><th></th><th>Publicación</th><th>Grupo</th><th class="r">${esc(label)}</th><th></th></tr></thead><tbody>
      ${list.slice(0, 40).map((x, i) => `<tr><td class="muted">${i + 1}</td><td class="cth" data-post="${esc(x.id)}">${thumb(x)}</td><td data-post="${esc(x.id)}" class="ctt"><b>${esc(x.title)}</b><div class="rank-sub">${platBadge(x.platform)} <span>${esc(FORMATS[x.format] || '')}</span><span>· ${esc(accountOf(ctx.state, x.account_id)?.handle || '')}</span><span>· ${fmtDate(x.published_at)}</span></div></td><td><span class="cmp-g">${sideOf(x)}</span></td><td class="r"><b class="${L.cm === 'idx' ? (x.idx >= 1 ? 'up' : 'down') : ''}">${show(get(x), kind)}</b></td><td class="r"><button class="btn sm ${L.picks.includes(x.id) ? 'primary' : ''}" data-pick="${esc(x.id)}">${L.picks.includes(x.id) ? '✓ Elegida' : 'Comparar'}</button></td></tr>`).join('')}
      </tbody></table>${list.length > 40 ? `<p class="small muted">Se muestran las 40 primeras de ${list.length}.</p>` : ''}` : '<p class="muted">No hay publicaciones con este dato.</p>'}</section>`;
}

export const content = {
  render(ctx) {
    ctx.local.rmode ??= 'top';
    const posts = filterPosts(ctx.enriched, ALL, ctx.p), prevPosts = filterPosts(ctx.enriched, ALL, ctx.prev);
    if (!posts.length) return pageHead('Rankings', '', ctx) + empty('Sin publicaciones en el periodo', 'Cambie el periodo o importe métricas por publicación.', '<a class="btn primary" href="#importacion">Importar publicaciones</a>');
    const tab = (k, l) => `<button class="${ctx.local.rmode === k ? 'on' : ''}" data-rmode="${k}">${l}</button>`;
    return `${pageHead('Rankings', '', ctx)}
      <div class="seg big rtabs">${tab('top', 'Top publicaciones')}${tab('posts', 'Comparar publicaciones')}${tab('acc', 'Comparar cuentas y facultades')}</div>
      ${ctx.local.rmode === 'top' ? topBoard(ctx, posts) : ctx.local.rmode === 'posts' ? compareView(ctx) : renderBuilder(ctx, posts, prevPosts)}`;
  },
  after(el, ctx) {
    const L = ctx.local;
    el.querySelectorAll('[data-rmode]').forEach((b) => b.addEventListener('click', () => { L.rmode = b.dataset.rmode; ctx.rerender(); }));
    if (L.rmode === 'top') { bindTopBoard(el, ctx); bindPostClicks(el, ctx); return; }
    if (L.rmode !== 'posts') { bindBuilder(el, ctx, barChart); bindPostClicks(el, ctx); return; }
    el.querySelectorAll('[data-cf]').forEach((s) => s.addEventListener('change', () => { L[`cf${s.dataset.cf}`] = s.value; ctx.rerender(); }));
    el.querySelectorAll('[data-cp]').forEach((s) => s.addEventListener('change', () => { L[`cp${s.dataset.cp}`] = s.value; ctx.rerender(); }));
    el.querySelector('#cm')?.addEventListener('change', (e) => { L.cm = e.target.value; ctx.rerender(); });
    el.querySelector('#cu')?.addEventListener('change', (e) => { L.cu = e.target.value; ctx.rerender(); });
    el.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.pick; L.picks = L.picks.includes(id) ? L.picks.filter((p) => p !== id) : [...L.picks, id].slice(-2); ctx.rerender();
    }));
    bindPostClicks(el, ctx);
    const out = el.querySelector('#cmpOut');
    if (out && L.picks.length === 2) { comparePosts(L.picks[0], L.picks[1], ctx, out); out.classList.add('card', 'cmp-head2head'); out.insertAdjacentHTML('afterbegin', '<div class="cmp-lh"><h3>Cara a cara</h3><button class="btn sm" id="cmpClr">Quitar</button></div>'); out.querySelector('#cmpClr').onclick = () => { L.picks = []; ctx.rerender(); }; }
  },
};
