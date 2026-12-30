// "Publicaciones": el muro visual de cada cuenta. Se ven los posts de verdad (miniatura, tipo, fecha y hora),
// con sus cifras, cuál funcionó mejor y peor, qué formato rinde más y cómo creció la cuenta.
// Sin datos inventados: si la red no entregó una cifra, se muestra "—"; si no hay miniatura, un bloque del color del tipo.
import { esc, fmt, fmtCompact, isNum, empty, PLAT_COLOR } from '../ui/components.js';
import { PLATFORMS, FORMATS, FORMAT_COLOR, filterPosts } from '../core/analytics.js';
import { pageHead, bindPostClicks, accountOf } from './shared.js';
import { lineChart } from '../ui/charts.js';
import { monthCounts, monthTitle, monthPeriod } from '../core/query.js';

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const dShort = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${DOW[new Date(y, m - 1, dd).getDay()]} ${dd} ${MES[m - 1]}`; };
const n = (v) => (isNum(v) ? fmt(v, 'int') : '—');
const nc = (v) => (isNum(v) ? (v >= 10000 ? fmtCompact(v) : fmt(v, 'int')) : '—');
const med = (a) => { const v = a.filter(isNum).sort((x, y) => x - y); if (!v.length) return null; const h = v.length >> 1; return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
const okImg = (u) => u && /^(https:\/\/|data:image\/)/.test(u);
const vs = (x) => (isNum(x.idx) ? `${x.idx >= 1 ? '+' : '−'}${fmt(Math.abs(x.idx - 1) * 100, 'int')} %` : null);
const score = (x) => (isNum(x.idx) ? x.idx : null);
const PERS = { p: 'El mismo periodo del Dashboard', 7: 'Últimos 7 días', 30: 'Últimos 30 días', 90: 'Últimos 90 días' };
const addD = (d, k) => { const [y, m, dd] = d.split('-').map(Number); const x = new Date(y, m - 1, dd + k); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
// Periodo propio de esta vista (por defecto, el del menú). "Últimos N días" termina en el último dato cargado.
function wPeriod(ctx) { const k = ctx.local.wPer || 'p'; if (k === 'p') return ctx.p; if (k.startsWith('mes:')) return monthPeriod(k.slice(4), ctx.ref); const to = ctx.ref; return { ...ctx.p, from: addD(to, -(+k - 1)), to }; }
const SORTS = { recientes: 'Más recientes', mejor: 'Mejor vs su promedio', peor: 'Peor vs su promedio', alcance: 'Más alcance', interacciones: 'Más interacciones' };

export function card(x, s, big = false) {
  const a = accountOf(s, x.account_id); const col = FORMAT_COLOR[x.format] || '#9A948A'; const v = vs(x);
  const img = okImg(x.thumbnail_url) ? `<img src="${esc(x.thumbnail_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="wph">${esc(FORMATS[x.format] || 'Post')}</span>`;
  const nb = big ? nc : n;
  return `<article class="wcard${big ? ' big' : ''}" data-post="${esc(x.id)}" tabindex="0">
    <div class="wimg" style="--fc:${col}">${img}<span class="wfmt" style="background:${col}">${esc(FORMATS[x.format] || 'Otro')}</span>${v ? `<span class="wvs ${x.idx >= 1 ? 'up' : 'dn'}">${v}</span>` : x.perf === 'reciente' ? '<span class="wvs nw">Acumulando</span>' : ''}</div>
    <div class="wbody"><div class="wmeta"><i class="dot" style="background:${PLAT_COLOR[x.platform]}"></i>${esc(a?.handle || '')} · ${dShort(x.published_at)}${x.published_time ? ` · ${esc(x.published_time)}` : ''}</div>
      <p class="wtit">${esc(x.title || '(sin texto)')}</p>
      <dl class="wnums"><div><dt>Alcance</dt><dd>${nb(x.m.reach)}</dd></div>${big ? '' : `<div><dt>Reprod.</dt><dd>${nb(x.m.views)}</dd></div>`}<div><dt>Interacc.</dt><dd>${nb(x.interactions)}</dd></div>${big ? '' : `<div><dt>Guard.</dt><dd>${n(x.m.saves)}</dd></div><div><dt>Compart.</dt><dd>${n(x.m.shares)}</dd></div><div><dt>Seguim.</dt><dd>${n(x.m.follows)}</dd></div>`}</dl>
      ${x.url ? `<a class="wlink" data-ext href="${esc(x.url)}" target="_blank" rel="noopener">Ver en ${PLATFORMS[x.platform]} ↗</a>` : ''}</div></article>`;
}

export const wallView = {
  render(ctx) {
    const s = ctx.state;
    if (!s.posts.length) return pageHead('Publicaciones', '', ctx) + empty('Sin publicaciones', 'Importe el export de una cuenta o conecte la API.', '<a class="btn primary" href="#importacion">Importar</a>');
    const L = ctx.local; L.wSort ??= 'recientes'; L.wFmt ??= 'all'; L.wPer ??= '30';
    const inScope = (a) => a && (ctx.f.platform === 'all' || a.platform === ctx.f.platform) && (ctx.f.unit === 'all' || a.unit_id === ctx.f.unit);
    const accs = s.accounts.filter((a) => inScope(a) && s.posts.some((x) => x.account_id === a.id));
    if (L.wAcc && !accs.some((a) => a.id === L.wAcc)) L.wAcc = null;
    const ids = new Set(L.wAcc ? [L.wAcc] : accs.map((a) => a.id));
    const P = wPeriod(ctx);
    const period = filterPosts(ctx.enriched, { ...ctx.f, format: 'all' }, P).filter((x) => ids.has(x.account_id));
    const xs = period.filter((x) => L.wFmt === 'all' || x.format === L.wFmt);
    const sorted = [...xs].sort({
      recientes: (a, b) => (b.published_at + (b.published_time || '')).localeCompare(a.published_at + (a.published_time || '')),
      mejor: (a, b) => (score(b) ?? -1) - (score(a) ?? -1), peor: (a, b) => (score(a) ?? 99) - (score(b) ?? 99),
      alcance: (a, b) => (b.m.reach ?? -1) - (a.m.reach ?? -1), interacciones: (a, b) => (b.interactions ?? -1) - (a.interactions ?? -1) }[L.wSort]);
    const rated = xs.filter((x) => isNum(x.idx));
    const best = [...rated].filter((x) => x.idx > 1).sort((a, b) => b.idx - a.idx).slice(0, 3), worst = [...rated].sort((a, b) => a.idx - b.idx).filter((x) => !best.includes(x)).slice(0, 3);
    // Por formato: cuántas, alcance típico, interacciones típicas y rendimiento típico frente al promedio de su cuenta.
    const fmts = [...new Set(period.map((x) => x.format))].map((f) => { const g = period.filter((x) => x.format === f);
      return { f, c: g.length, reach: med(g.map((x) => x.m.reach)), inter: med(g.map((x) => x.interactions)), idx: med(g.map((x) => x.idx)) }; }).sort((a, b) => (b.idx ?? -1) - (a.idx ?? -1));
    const maxR = Math.max(1, ...fmts.map((r) => r.reach || 0));
    const accSel = `<select class="input sm" style="width:auto" id="wAcc" aria-label="Cuenta"><option value="">Todas las cuentas (${accs.length})</option>${accs.map((a) => `<option value="${a.id}" ${L.wAcc === a.id ? 'selected' : ''}>${PLATFORMS[a.platform]} · ${esc(a.handle)}</option>`).join('')}</select>`;
    const perSel = `<select class="input sm" style="width:auto" id="wPer" aria-label="Periodo">${Object.entries(PERS).map(([k, l]) => `<option value="${k}" ${(L.wPer || 'p') === k ? 'selected' : ''}>${l}</option>`).join('')}<optgroup label="Un mes">${[...monthCounts(ctx.enriched).keys()].map((k) => `<option value="mes:${k}" ${L.wPer === `mes:${k}` ? 'selected' : ''}>${monthTitle(k)}</option>`).join('')}</optgroup></select>`;
    const sortSel = `<select class="input sm" style="width:auto" id="wSort" aria-label="Ordenar">${Object.entries(SORTS).map(([k, l]) => `<option value="${k}" ${L.wSort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const chips = `<div class="seg" role="group" aria-label="Formato"><button class="btn sm ${L.wFmt === 'all' ? 'primary' : ''}" data-wfmt="all">Todos (${period.length})</button>${fmts.map((r) => `<button class="btn sm ${L.wFmt === r.f ? 'primary' : ''}" data-wfmt="${r.f}">${esc(FORMATS[r.f] || r.f)} (${r.c})</button>`).join('')}</div>`;
    const noThumb = xs.filter((x) => !okImg(x.thumbnail_url)).length;
    const snaps = s.account_snapshots.filter((z) => ids.has(z.account_id) && z.date >= P.from && z.date <= P.to && isNum(z.followers));
    const highlight = rated.length ? `<div class="wgrid2">
        <section class="card"><h3 class="wh">Lo que mejor funcionó</h3><p class="small muted">Alcance frente al promedio de su propia cuenta.</p><div class="wrow">${best.map((x) => card(x, s, true)).join('') || '<p class="small muted">Ninguna superó el promedio de su cuenta.</p>'}</div></section>
        <section class="card"><h3 class="wh">Lo que no funcionó</h3><p class="small muted">Las de menor alcance frente a su promedio.</p><div class="wrow">${worst.map((x) => card(x, s, true)).join('') || '<p class="small muted">Pocas publicaciones para comparar.</p>'}</div></section></div>`
      : '<div class="card"><p class="small muted">Para decir qué funcionó mejor se necesitan al menos 5 publicaciones previas de la misma cuenta.</p></div>';
    const fmtTable = `<section class="card"><h3 class="wh">¿Qué tipo de publicación rinde más?</h3><div class="scroll"><table class="table"><thead><tr><th>Tipo</th><th class="num">Publ.</th><th>Alcance típico</th><th class="num">Interacc.</th><th class="num">vs promedio</th></tr></thead><tbody>
      ${fmts.map((r) => `<tr><td><span class="badge" style="background:${FORMAT_COLOR[r.f] || '#999'};color:#fff">${esc(FORMATS[r.f] || r.f)}</span></td><td class="num">${r.c}</td><td><div class="wbar"><i style="width:${((r.reach || 0) / maxR) * 100}%;background:${FORMAT_COLOR[r.f] || '#999'}"></i><span>${n(r.reach)}</span></div></td><td class="num">${n(r.inter)}</td><td class="num ${isNum(r.idx) ? (r.idx >= 1 ? 'up' : 'down') : ''}">${isNum(r.idx) ? `${r.idx >= 1 ? '+' : '−'}${fmt(Math.abs(r.idx - 1) * 100, 'int')} %` : '—'}</td></tr>`).join('')}</tbody></table></div>
      <p class="small muted">"Típico" es la mediana: no la mueve un solo post viral. Que un formato rinda más aquí no prueba que el formato sea la causa.</p></section>`;
    const growth = `<section class="card"><h3 class="wh">Crecimiento de seguidores</h3><p class="small muted">Seguidores ganados netos desde el primer día del periodo, por cuenta.</p>${snaps.length > 1 ? '<div class="fig" style="min-height:240px"><canvas id="wFol"></canvas></div>' : '<p class="small muted">Sin seguidores diarios en este periodo para esta selección.</p>'}</section>`;
    return pageHead('Publicaciones', `Lo que se publicó del ${dShort(P.from)} al ${dShort(P.to)}, visto como en la red, con sus cifras`, ctx, `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end"><a class="btn" href="#dia" title="Qué se publicó en un día concreto y cómo le va a cada publicación">Ver por día</a>${perSel}${accSel}${sortSel}</div>`)
      + `<div style="margin:6px 0 14px">${chips}</div>` + highlight
      + `<div class="wgrid2">${fmtTable}${growth}</div>`
      + `<section style="margin-top:16px"><div class="row between"><h3 class="wh">Todas las publicaciones (${xs.length})</h3>${noThumb ? `<span class="small muted">${noThumb} sin miniatura: cargue el archivo de miniaturas o conecte la API.</span>` : ''}</div>
        <div class="wall">${sorted.map((x) => card(x, s)).join('') || '<p class="small muted">No hay publicaciones con estos filtros.</p>'}</div></section>`;
  },
  after(el, ctx) {
    const L = ctx.local;
    el.querySelector('#wAcc')?.addEventListener('change', (e) => { L.wAcc = e.target.value || null; ctx.rerender(); });
    el.querySelector('#wPer')?.addEventListener('change', (e) => { L.wPer = e.target.value; ctx.rerender(); });
    el.querySelector('#wSort')?.addEventListener('change', (e) => { L.wSort = e.target.value; ctx.rerender(); });
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-wfmt]'); if (b) { L.wFmt = b.dataset.wfmt; ctx.rerender(); } });
    bindPostClicks(el, ctx);
    const cv = el.querySelector('#wFol'); if (!cv) return;
    const s = ctx.state; const ids = L.wAcc ? [L.wAcc] : s.accounts.map((a) => a.id);
    const P = wPeriod(ctx);
    const snaps = s.account_snapshots.filter((z) => ids.includes(z.account_id) && z.date >= P.from && z.date <= P.to && isNum(z.followers));
    const dates = [...new Set(snaps.map((z) => z.date))].sort();
    const accIds = [...new Set(snaps.map((z) => z.account_id))].slice(0, 8);
    const pal = ['#0F4495', '#E8561E', '#2F7D5B', '#8E5BB5', '#D6457A', '#5B8DD6', '#B8860B', '#292929'];
    // Una línea por cuenta, en cambio neto desde el primer día del periodo (así se comparan cuentas de distinto tamaño).
    lineChart(cv, dates.map((d) => `${+d.slice(8)} ${MES[+d.slice(5, 7) - 1]}`), accIds.map((id, i) => { const rows = new Map(snaps.filter((z) => z.account_id === id).map((z) => [z.date, z.followers])); const first = rows.get(dates.find((d) => rows.has(d)));
      const a = accountOf(s, id); return { label: `${a?.platform === 'facebook' ? 'FB' : a?.platform === 'tiktok' ? 'TT' : 'IG'} ${a?.handle || ''}`.slice(0, 32), data: dates.map((d) => (rows.has(d) ? rows.get(d) - first : null)), color: pal[i % pal.length], spanGaps: true }; }));
  },
};
