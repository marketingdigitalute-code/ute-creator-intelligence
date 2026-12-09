// Rendimiento de creadores
import { section, esc, info, table, note, platBadge, isNum, empty, fmt, fmtCompact, fmtDate, avatar, modal, ICONS, SERIES, tabs } from '../ui/components.js';
import { barChart, lineChart } from '../ui/charts.js';
import { creatorStats, creatorUnitAt, filterPosts, postStats, PLATFORMS, FORMATS_PL, FUNNEL, FUNNEL_COLOR } from '../core/analytics.js';
import { delta, groupBy, monthLabel, fmtSigned, median, endOfMonth } from '../core/metrics.js';
import { pageHead, unitName, bindTabs, bindPostClicks, perfPill } from './shared.js';

const QUESTIONS = [
  ['¿Quién genera más alcance?', 'reach', 'alcance acumulado', 'int'],
  ['¿Quién genera más interacción?', 'interactions', 'interacciones', 'int'],
  ['¿Quién consigue más compartidos?', 'shares', 'compartidos', 'int'],
  ['¿Quién produce más contenido?', 'n', 'publicaciones', 'int'],
  ['¿Quién genera más tráfico?', 'clicks', 'clics medidos', 'int'],
  ['¿Quién tiene mejor rendimiento por publicación?', 'reach_med', 'alcance típico por publicación', 'int'],
  ['¿Quién tiene mejor engagement?', 'er', 'engagement por alcance', 'pct'],
];

export const creators = {
  render(ctx) {
    ctx.local.crSort ??= 'reach_med'; ctx.local.crCmp ??= [];
    const rows = creatorStats(ctx.state, ctx.f, ctx.p, ctx.enriched);
    if (!rows.length) return pageHead('Creadores', '', ctx) + empty('Sin publicaciones de creadores en el periodo', 'Asocie publicaciones a creadores al importar (columna "creador").');
    const answer = ([q, k, noun, kind]) => {
      const v = rows.filter((r) => isNum(r[k]) && (k !== 'reach_med' && k !== 'er' ? true : r.n >= 3));
      if (!v.length) return `<div class="card"><h3>${q}</h3><p class="muted small">Sin datos suficientes.</p></div>`;
      const top = [...v].sort((a, b) => b[k] - a[k])[0];
      return `<div class="card"><div class="small muted">${q}</div><div class="row" style="margin-top:8px;flex-wrap:nowrap">${avatar(top.creator)}<div><b>${esc(top.creator.name)}</b><div class="small muted">${fmt(top[k], kind)} ${noun}${k === 'reach_med' || k === 'er' ? ' · mín. 3 publicaciones' : ''}</div></div></div></div>`;
    };
    const improved = rows.filter((r) => r.n >= 3 && r.prev.n >= 3 && isNum(r.reach_med) && isNum(r.prev.reach_med)).map((r) => ({ r, d: delta(r.reach_med, r.prev.reach_med) })).sort((a, b) => b.d.pct - a.d.pct)[0];
    const sortOpts = [['reach_med', 'Alcance por publicación (mediana)'], ['reach', 'Alcance acumulado'], ['er', 'Engagement por alcance'], ['interactions', 'Interacciones'], ['shares', 'Compartidos'], ['n', 'Publicaciones'], ['clicks', 'Clics'], ['leads', 'Leads']];
    const cmp = rows.filter((r) => ctx.local.crCmp.includes(r.creator.id));
    return `${pageHead('Creadores', 'Resultados absolutos y eficiencia por publicación. Publicar más no garantiza el primer lugar: compare siempre ambas columnas.', ctx)}
      <div class="banner binfo">${ICONS.info}<div><b>Cómo se mide.</b> Los creadores son personas del equipo que producen publicaciones para las cuentas oficiales. Se mide lo que generaron sus publicaciones; los seguidores de las cuentas no se reparten entre creadores. "Índice vs cuenta" compara cada publicación con la mediana de su propia cuenta, para que publicar en la cuenta grande de la UTE no infle el resultado.</div></div>
      ${monthSummary(ctx)}
      ${section('Respuestas rápidas', '', `<div class="grid g4">${QUESTIONS.map(answer).join('')}<div class="card"><div class="small muted">¿Quién ha mejorado frente al periodo anterior?</div>${improved ? `<div class="row" style="margin-top:8px;flex-wrap:nowrap">${avatar(improved.r.creator)}<div><b>${esc(improved.r.creator.name)}</b><div class="small muted">Alcance por publicación ${fmtSigned(improved.d.pct, 'pct')}</div></div></div>` : '<p class="small muted">Se necesitan 3 publicaciones en ambos periodos.</p>'}</div></div>`)}
      ${section('Ranking general', '', `<div class="card"><div class="row between" style="margin-bottom:10px"><div class="fsel" style="min-width:260px"><label>Ordenar por</label><select id="crSort">${sortOpts.map(([k, l]) => `<option value="${k}" ${ctx.local.crSort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div><span class="small muted">Clic en un creador para ver su ficha.</span></div>
        ${table([
          { key: 'c', label: 'Creador', html: (r) => `<div class="row" style="flex-wrap:nowrap">${avatar(r.creator)}<div><b>${esc(r.creator.name)}</b><div class="rank-sub">${esc(unitName(ctx.state, creatorUnitAt(ctx.state, r.creator.id, ctx.p.to)))} · ${r.platforms.map(platBadge).join(' ')}</div></div></div>` },
          { key: 'n', label: 'Publicaciones', get: (r) => r.n, kind: 'int' },
          { key: 'reach', label: 'Alcance acumulado', get: (r) => r.reach, kind: 'int', info: 'reach' },
          { key: 'reach_med', label: 'Alcance por publicación', get: (r) => r.reach_med, kind: 'int', info: 'per_post', bar: true },
          { key: 'views', label: 'Reproducciones', get: (r) => r.views, kind: 'int' },
          { key: 'interactions', label: 'Interacciones', get: (r) => r.interactions, kind: 'int' },
          { key: 'er', label: 'Engagement', get: (r) => r.er, kind: 'pct', info: 'er_reach' },
          { key: 'shares', label: 'Compartidos', get: (r) => r.shares, kind: 'int' },
          { key: 'saves', label: 'Guardados', get: (r) => r.saves, kind: 'int' },
          { key: 'clicks', label: 'Clics', get: (r) => r.clicks, kind: 'int' },
          { key: 'leads', label: 'Leads', get: (r) => r.leads, kind: 'int', info: 'leads' },
        ], rows.map((r) => ({ ...r, _attrs: `data-creator="${esc(r.creator.id)}" style="cursor:pointer"` })), { sort: ctx.local.crSort })}
        ${note('Seguidores atribuibles: solo se muestran cuando exista medición directa (por ejemplo, "follows" desde la publicación en Instagram). El crecimiento de la cuenta institucional no se reparte entre creadores.')}</div>`)}
      ${section('Comparar creadores', 'Seleccione dos o más.', `<div class="card"><div class="chips" id="crChips">${rows.map((r) => `<button class="chip ${ctx.local.crCmp.includes(r.creator.id) ? 'on' : ''}" data-cid="${esc(r.creator.id)}">${esc(r.creator.name)}</button>`).join('')}</div>
        ${cmp.length >= 2 ? `<div class="grid g2" style="margin-top:16px"><div class="chart"><canvas id="cmpTot"></canvas></div><div class="chart"><canvas id="cmpEff"></canvas></div></div>
          ${table([{ key: 'c', label: 'Indicador', get: (r) => r.l }, ...cmp.map((c) => ({ key: c.creator.id, label: c.creator.name, get: (r) => r.v(c), kind: 'int' }))],
            [['Publicaciones', (c) => c.n], ['Alcance acumulado', (c) => c.reach], ['Alcance por publicación', (c) => c.reach_med], ['Reproducciones por video', (c) => c.views_med], ['Interacciones', (c) => c.interactions], ['Compartidos', (c) => c.shares], ['Guardados', (c) => c.saves], ['Clics', (c) => c.clicks], ['Leads', (c) => c.leads]].map(([l, v]) => ({ l, v })))}
          ${table([{ key: 'c', label: 'Indicador', get: (r) => r.l }, ...cmp.map((c) => ({ key: c.creator.id, label: c.creator.name, get: (r) => r.v(c), kind: 'pct' }))], [{ l: 'Engagement por alcance', v: (c) => c.er }])}` : '<p class="muted small" style="margin-top:12px">Seleccione al menos dos creadores para compararlos.</p>'}</div>`)}`;
  },
  after(el, ctx) {
    el.querySelector('#crSort')?.addEventListener('change', (e) => { ctx.local.crSort = e.target.value; ctx.rerender(); });
    el.querySelector('#crChips')?.addEventListener('click', (e) => { const b = e.target.closest('[data-cid]'); if (!b) return; const id = b.dataset.cid; const s = new Set(ctx.local.crCmp); s.has(id) ? s.delete(id) : s.add(id); ctx.local.crCmp = [...s]; ctx.rerender(); });
    el.addEventListener('click', (e) => { if (e.target.closest('[data-post]')) return; const r = e.target.closest('[data-creator]'); if (r) openCreator(r.dataset.creator, ctx); });
    bindPostClicks(el, ctx);
    el.querySelector('#crMonth')?.addEventListener('change', (e) => { ctx.local.crMonth = e.target.value; ctx.rerender(); });
    const rows = creatorStats(ctx.state, ctx.f, ctx.p, ctx.enriched).filter((r) => ctx.local.crCmp.includes(r.creator.id));
    if (rows.length >= 2) {
      const L = rows.map((r) => r.creator.name.replace(' (DEMO)', '')), C = rows.map((_, i) => SERIES[i % SERIES.length]);
      barChart(el.querySelector('#cmpTot'), L, [{ label: 'Alcance acumulado', data: rows.map((r) => r.reach), backgroundColor: C }]);
      barChart(el.querySelector('#cmpEff'), L, [{ label: 'Alcance por publicación (mediana)', data: rows.map((r) => r.reach_med), backgroundColor: C }]);
    }
  },
};

export function openCreator(id, ctx) {
  const s = ctx.state; const c = s.creators.find((x) => x.id === id); if (!c) return;
  const all = ctx.enriched.filter((x) => x.creator_id === id);
  const inP = filterPosts(all, { ...ctx.f, creator: id }, ctx.p); const st = postStats(inP);
  const hist = s.creator_assignments.filter((a) => a.creator_id === id).sort((a, b) => (a.start_date < b.start_date ? -1 : 1));
  const m = modal(`<div class="modal-head"><div class="row" style="flex-wrap:nowrap">${avatar(c)}<div><h2>${esc(c.name)}</h2><div class="rank-sub">${esc(unitName(s, creatorUnitAt(s, id, ctx.p.to)) || 'Sin unidad asignada')}</div></div></div><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <div class="kv">
      <div><span>Publicaciones ${info('posts')}</span><b>${st.n}</b></div><div><span>Alcance acumulado ${info('reach')}</span><b>${fmtCompact(st.reach)}</b></div>
      <div><span>Reproducciones ${info('views')}</span><b>${fmtCompact(st.views)}</b></div><div><span>Interacciones ${info('interactions')}</span><b>${fmtCompact(st.interactions)}</b></div>
      <div><span>Engagement promedio ${info('er_reach')}</span><b>${fmt(st.er, 'pct')}</b></div><div><span>Compartidos ${info('shares')}</span><b>${fmt(st.shares)}</b></div>
      <div><span>Guardados ${info('saves')}</span><b>${fmt(st.saves)}</b></div><div><span>Clics ${info('clicks')}</span><b class="${isNum(st.clicks) ? '' : 'na'}">${fmt(st.clicks)}</b></div>
      <div><span>Leads atribuibles ${info('leads')}</span><b class="${isNum(st.leads) ? '' : 'na'}">${fmt(st.leads)}</b></div>
      <div><span>Sobre su media</span><b>${inP.filter((x) => x.perf === 'alto').length} de ${inP.filter((x) => x.perf && x.perf !== 'reciente').length}</b></div>
    </div>
    <h3 style="margin:18px 0 8px">Publicaciones del periodo</h3>
    <div class="rank" style="max-height:280px;overflow:auto">${[...inP].sort((a, b) => (b.published_at > a.published_at ? 1 : -1)).map((x) => `<div class="rank-row cr-post" data-post="${esc(x.id)}" role="button" tabindex="0"><div class="rank-n small">${fmtDate(x.published_at).slice(0, 6)}</div><div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)} ${esc(FORMATS_PL[x.format] || '')} · ${esc(FUNNEL[x.funnel_stage] || 'sin etapa')}</div></div><div class="rank-val">${fmtCompact(x.m.reach)} ${perfPill(x)}</div></div>`).join('') || '<p class="muted small">Sin publicaciones.</p>'}</div>
    <h3 style="margin:18px 0 8px">Historial de unidades</h3>
    <div class="small">${hist.map((a) => `<div>${esc(unitName(s, a.unit_id))}: desde ${fmtDate(a.start_date)}${a.end_date ? ` hasta ${fmtDate(a.end_date)}` : ' (vigente)'}</div>`).join('') || 'Sin unidad asignada'}</div>
    <p class="note">Las publicaciones conservan la unidad vigente al momento de publicarse, aunque el creador cambie de unidad.</p>
    <h3 style="margin:18px 0 8px">Evolución mensual (todo el histórico)</h3><div class="chart"><canvas id="crEvo"></canvas></div>`, { wide: true });
  const by = groupBy(all, (x) => x.published_at.slice(0, 7)); const keys = [...by.keys()].sort();
  lineChart(m.el.querySelector('#crEvo'), keys.map(monthLabel), [
    { label: 'Alcance por publicación (mediana)', data: keys.map((k) => postStats(by.get(k)).reach_med), color: '#0F4495' },
    { label: 'Publicaciones', data: keys.map((k) => by.get(k).length), color: '#D97745', yAxisID: 'y2', kind: 'int' }], { y2: 'int' });
  bindPostClicks(m.el, ctx);
}

const TYPE_ORDER = ['historia', 'imagen', 'carrusel', 'reel', 'video', 'tiktok'];
const TYPE_SHORT = { historia: 'Hist', imagen: 'Post', carrusel: 'Carr', reel: 'Reel', video: 'Video', tiktok: 'TT' };
/** Qué generó cada creador en un mes: volumen por tipo, embudo, resultados e índice frente a su cuenta. */
function monthSummary(ctx) {
  const months = [...new Set(ctx.enriched.map((x) => x.published_at.slice(0, 7)))].sort().reverse();
  ctx.local.crMonth ??= ctx.p.to.slice(0, 7);
  if (!months.includes(ctx.local.crMonth)) ctx.local.crMonth = months[0];
  const mk = ctx.local.crMonth; if (!mk) return '';
  const [y, m] = mk.split('-').map(Number);
  const posts = filterPosts(ctx.enriched, { ...ctx.f, creator: 'all' }, { from: `${mk}-01`, to: endOfMonth(y, m - 1) });
  const groups = new Map();
  for (const x of posts) { const k = x.creator_id || '__none'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const rows = [...groups.entries()].map(([k, xs]) => {
    const st = postStats(xs); const idx = xs.map((x) => x.idx).filter(isNum);
    const best = [...xs].filter((x) => isNum(x.idx)).sort((a, b) => b.idx - a.idx)[0];
    return { k, name: k === '__none' ? 'Sin asignar' : ctx.state.creators.find((c) => c.id === k)?.name || '—', xs, st, idxMed: idx.length >= 3 ? median(idx) : null, hi: xs.filter((x) => x.perf === 'alto').length, best };
  }).sort((a, b) => (a.k === '__none') - (b.k === '__none') || (b.idxMed ?? -1) - (a.idxMed ?? -1));
  const types = (xs) => TYPE_ORDER.map((t) => { const n = xs.filter((x) => x.format === t).length; return n ? `<span class="tchip" title="${FORMATS_PL[t]}">${TYPE_SHORT[t]} <b>${n}</b></span>` : ''; }).join('');
  const funnel = (xs) => `<div class="fbar" title="${Object.entries(FUNNEL).map(([k, l]) => `${l}: ${xs.filter((x) => x.funnel_stage === k).length}`).join(' · ')} · Sin etapa: ${xs.filter((x) => !x.funnel_stage).length}">${Object.keys(FUNNEL).map((k) => { const n = xs.filter((x) => x.funnel_stage === k).length; return n ? `<i style="flex:${n};background:${FUNNEL_COLOR[k]}"></i>` : ''; }).join('')}${xs.some((x) => !x.funnel_stage) ? `<i style="flex:${xs.filter((x) => !x.funnel_stage).length};background:#D8D4CC"></i>` : ''}</div>`;
  const idxTxt = (v) => (isNum(v) ? `<b class="${v >= 1.15 ? 'up' : v <= 0.85 ? 'down' : ''}">${fmt(v, 'dec')}×</b>` : '<span class="muted">—</span>');
  return section(`Resumen del mes`, 'Qué generó cada creador en el mes: publicaciones por tipo, etapa del embudo, resultados acumulados y su rendimiento vs el promedio de cada cuenta (solo con 3+ publicaciones).', `<div class="card">
    <div class="row between" style="margin-bottom:10px"><div class="fsel"><label for="crMonth">Mes</label><select id="crMonth">${months.map((k) => `<option value="${k}" ${k === mk ? 'selected' : ''}>${monthLabel(k)}</option>`).join('')}</select></div>
    <div class="legend small">${Object.entries(FUNNEL).map(([k, l]) => `<span><i class="dot" style="background:${FUNNEL_COLOR[k]}"></i>${l}</span>`).join('')}<span><i class="dot" style="background:#D8D4CC"></i>Sin etapa</span></div></div>
    <div class="tbl-wrap"><table class="msum"><thead><tr><th>Creador</th><th class="r">Publ.</th><th>Tipos</th><th>Embudo</th><th class="r">Alcance</th><th class="r">Reprod.</th><th class="r">Interacc.</th><th class="r">Sobre su media</th><th class="r">Índice vs cuenta</th><th>Mejor publicación</th></tr></thead><tbody>
    ${rows.map((r) => `<tr ${r.k !== '__none' ? `data-creator="${esc(r.k)}" style="cursor:pointer"` : ''}><td><b>${esc(r.name)}</b></td><td class="r">${r.xs.length}</td><td>${types(r.xs)}</td><td>${funnel(r.xs)}</td><td class="r">${fmtCompact(r.st.reach)}</td><td class="r">${fmtCompact(r.st.views)}</td><td class="r">${fmtCompact(r.st.interactions)}</td><td class="r">${r.hi}</td><td class="r">${idxTxt(r.idxMed)}</td><td>${r.best ? `<button class="linkbtn" data-post="${esc(r.best.id)}">${esc(r.best.title.slice(0, 34))}${r.best.title.length > 34 ? '…' : ''}</button>` : '—'}</td></tr>`).join('') || '<tr><td colspan="10" class="muted">Sin publicaciones en el mes.</td></tr>'}
    </tbody></table></div></div>`);
}
