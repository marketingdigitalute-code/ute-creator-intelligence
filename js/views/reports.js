// Reportes ejecutivos mensuales
import { section, esc, ICONS, toast, isNum, fmt, fmtCompact, note, fmtDate, table, platBadge, PLAT_COLOR } from '../ui/components.js';
import { lineChart, barChart } from '../ui/charts.js';
import { executiveKpis, filterPosts, postStats, groupStats, creatorStats, unitStats, topN, audienceData, communityStats, PLATFORMS, FORMATS, monthlySeries } from '../core/analytics.js';
import { generateInsights } from '../core/insights.js';
import { delta, fmtSigned, endOfMonth, monthLabel, previousPeriod } from '../core/metrics.js';
import { exportPDF, exportXLSX, exportCSV, numOrNull } from '../export/exporter.js';
import { creatorName, unitName } from './shared.js';

function monthsAvailable(state) {
  const s = new Set(state.posts.map((p) => p.published_at.slice(0, 7)).concat(state.account_snapshots.map((x) => x.date.slice(0, 7))));
  return [...s].sort().reverse();
}
function build(ctx, month) {
  const [y, m] = month.split('-').map(Number);
  const p = { from: `${month}-01`, to: endOfMonth(y, m - 1) }, prev = previousPeriod(p);
  const f = ctx.f, s = ctx.state, E = ctx.enriched;
  const cur = executiveKpis(s, f, p, E), pr = executiveKpis(s, f, prev, E);
  const posts = filterPosts(E, f, p);
  const com = communityStats(s, f, p), comP = communityStats(s, f, prev);
  const cr = creatorStats(s, f, p, E).sort((a, b) => (b.reach ?? -1) - (a.reach ?? -1));
  const un = unitStats(s, f, p, E).filter((u) => u.n || isNum(u.followers));
  const ins = generateInsights(s, f, p, E);
  const aud = audienceData(s, f, 'seguidores');
  const geo = Object.values(aud).map((a) => ({ cuenta: `${PLATFORMS[a.account.platform]} ${a.account.handle}`, fecha: a.date, ciudades: (a.dims.get('ciudad') || []).sort((x, y2) => y2.value_pct - x.value_pct).slice(0, 5).map((r) => `${r.key} ${fmt(r.value_pct, 'pct')}`).join(', ') || 'No disponible' }));
  const kp = (l, a, b, kind = 'int') => { const d = delta(a, b); return [l, isNum(a) ? fmt(a, kind) : null, isNum(b) ? fmt(b, kind) : null, isNum(d.abs) ? fmtSigned(d.abs, kind === 'pct' ? 'dec' : 'int') : null, isNum(d.pct) ? fmtSigned(d.pct, 'pct') : null]; };
  const C = cur.ps, P = pr.ps;
  return { p, prev, month, cur, pr, posts, com, comP, cr, un, ins, geo,
    summary: [kp('Seguidores al cierre (institucionales)', cur.com.end, pr.com.end), kp('Crecimiento neto', cur.com.net, pr.com.net), kp('Alcance acumulado', C.reach, P.reach), kp('Reproducciones', C.views, P.views), kp('Interacciones', C.interactions, P.interactions), kp('Engagement por alcance', C.er, P.er, 'pct'), kp('Publicaciones', C.n, P.n), kp('Creadores activos', C.creators, P.creators), kp('Leads rastreados', C.leads, P.leads)],
    production: groupStats(posts, (x) => x.format).map((g) => [FORMATS[g.key] || g.key, g.n, numOrNull(g.reach_med), numOrNull(g.er)]),
    platforms: Object.keys(PLATFORMS).map((pl) => { const c = com.byPlatform[pl], g = groupStats(posts.filter((x) => x.platform === pl), () => pl)[0]; return [PLATFORMS[pl], c.end, c.net, numOrNull(c.pct), g?.reach ?? null, g?.views ?? null, numOrNull(g?.er)]; }),
  };
}

export const reports = {
  render(ctx) {
    const months = monthsAvailable(ctx.state);
    if (!months.length) return '<div class="page-head"><div><h1>Reportes</h1></div></div><div class="card empty"><h3>Sin datos</h3><p>Importe información para generar reportes.</p></div>';
    // por defecto: último mes completo
    ctx.local.repMonth ??= months.find((mm) => endOfMonth(+mm.slice(0, 4), +mm.slice(5, 7) - 1) <= ctx.ref) || months[0];
    const R = build(ctx, ctx.local.repMonth);
    const C = R.cur.ps;
    const h = (n, t) => `<h2 style="margin:28px 0 10px">${n}. ${t}</h2>`;
    const tableRows = (head, body) => `<div class="table-wrap"><table><thead><tr>${head.map((x, i) => `<th class="${i ? 'r' : ''}">${esc(x)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((v, i) => `<td class="${i ? 'r' : ''}">${v === null || v === undefined ? '<span class="na">No disponible</span>' : esc(typeof v === 'number' ? fmt(v, Number.isInteger(v) ? 'int' : 'dec') : v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    return `<div class="page-head"><div><h1>Reportes</h1><p>Informe mensual para la Dirección de Marketing. Respeta los filtros de plataforma, unidad y creador seleccionados arriba.</p></div>
      <div class="row no-print"><div class="fsel"><label>Mes del informe</label><select id="repMonth">${months.map((mm) => `<option value="${mm}" ${mm === ctx.local.repMonth ? 'selected' : ''}>${monthLabel(mm)}</option>`).join('')}</select></div>
      <button class="btn primary" id="pdf">${ICONS.download} PDF</button><button class="btn" id="xlsx">${ICONS.download} Excel</button><button class="btn" id="csv">${ICONS.download} CSV</button></div></div>
      <div class="card" style="padding:clamp(20px,3vw,40px)" id="report">
        <div style="border-left:4px solid var(--ute-orange);padding-left:14px"><h1>Informe de impacto digital · ${monthLabel(R.month)}</h1><p class="muted" style="margin:6px 0 0">${fmtDate(R.p.from)} – ${fmtDate(R.p.to)} · comparado con ${fmtDate(R.prev.from)} – ${fmtDate(R.prev.to)}</p></div>
        ${h(1, 'Resumen ejecutivo')}<p style="font-size:16px">${execSummary(R)}</p>${tableRows(['Indicador', 'Mes', 'Mes anterior', 'Diferencia', 'Variación'], R.summary)}
        ${h(2, 'Crecimiento de comunidad')}${tableRows(['Plataforma', 'Seguidores', 'Neto', 'Crec. %', 'Alcance', 'Reproducciones', 'Engagement %'], R.platforms)}<p class="small muted">Crecimiento observado durante el periodo en cuentas institucionales. No se atribuye a creadores.</p>
        ${h(3, 'Alcance')}<p>Alcance acumulado de ${fmt(C.reach)} en ${C.n} publicaciones; alcance típico por publicación de ${fmt(C.reach_med)}. Es la suma por publicación, no personas únicas.</p>
        ${h(4, 'Reproducciones')}<p>${fmt(C.views)} reproducciones en ${C.videos} videos; un video típico logró ${fmt(C.views_med)}.</p><div class="chart sm"><canvas id="repEvo"></canvas></div>
        ${h(5, 'Engagement')}<p>Engagement por alcance de ${fmt(C.er, 'pct')} (${fmt(R.pr.ps.er, 'pct')} el mes anterior). Fórmula: (me gusta + comentarios + compartidos + guardados) ÷ alcance × 100.</p>
        ${h(6, 'Producción de contenido')}${tableRows(['Formato', 'Publicaciones', 'Alcance típico', 'Engagement %'], R.production)}
        ${h(7, 'Rendimiento de creadores')}${tableRows(['Creador', 'Publicaciones', 'Alcance acumulado', 'Alcance por publicación', 'Engagement %'], R.cr.slice(0, 10).map((c) => [c.creator.name, c.n, c.reach, c.reach_med, numOrNull(c.er)]))}
        ${h(8, 'Resultados por facultad y unidad')}${tableRows(['Unidad', 'Seguidores', 'Crec. %', 'Publicaciones', 'Alcance por publicación', 'Engagement %'], R.un.map((u) => [u.unit.name, u.followers, numOrNull(u.growthPct), u.n, u.reach_med, numOrNull(u.er)]))}
        ${h(9, 'Analítica geográfica')}${R.geo.length ? tableRows(['Cuenta', 'Fecha del dato', 'Principales ciudades (seguidores)'], R.geo.map((g) => [g.cuenta, fmtDate(g.fecha), g.ciudades])) : '<p class="na-txt">No disponible: no hay datos de audiencia importados.</p>'}
        ${h(10, 'Mejores publicaciones')}${tableRows(['Publicación', 'Plataforma', 'Alcance', 'Reproducciones', 'Compartidos', 'Engagement %'], topN(R.posts, 'reach', 10).map((x) => [x.title, PLATFORMS[x.platform], x.m.reach, x.m.views, x.m.shares, numOrNull(x.er)]))}
        ${h(11, 'Comparación con el mes anterior')}<div class="chart sm"><canvas id="repCmp"></canvas></div>
        ${h(12, 'Hallazgos')}<ul>${R.ins.map((i) => `<li style="margin-bottom:6px"><b>${esc(i.title)}:</b> ${esc(i.text)} <span class="small muted">(${esc(i.evidence || '')})</span></li>`).join('')}</ul>
        ${h(13, 'Recomendaciones')}${R.ins.filter((i) => i.rec).length ? `<ul>${R.ins.filter((i) => i.rec).map((i) => `<li style="margin-bottom:6px">${esc(i.rec)}</li>`).join('')}</ul>` : '<p class="muted">Los datos del mes no tienen muestra suficiente para recomendaciones sólidas.</p>'}
        <p class="small muted" style="margin-top:24px">Fuentes: ${[...new Set(R.posts.map((x) => x.source))].map((x) => ({ demo: 'DATOS DEMO (ficticios)', import: 'archivos importados', api: 'API oficial' }[x] || x)).join(', ') || '—'}. "No disponible" indica que la plataforma no entregó el dato; no equivale a cero.</p>
      </div>`;
  },
  after(el, ctx) {
    el.querySelector('#repMonth')?.addEventListener('change', (e) => { ctx.local.repMonth = e.target.value; ctx.rerender(); });
    if (!el.querySelector('#report')) return;
    const R = build(ctx, ctx.local.repMonth);
    const [y, m] = R.month.split('-').map(Number);
    const from = new Date(y, m - 6, 1);
    const ser = monthlySeries(ctx.state, ctx.f, { from: `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`, to: R.p.to }, ctx.enriched);
    const evo = lineChart(el.querySelector('#repEvo'), ser.map((s) => monthLabel(s.month)), [{ label: 'Reproducciones', data: ser.map((s) => s.views), color: '#D97745' }, { label: 'Alcance acumulado', data: ser.map((s) => s.reach), color: '#0F4495' }]);
    const C = R.cur.ps, P = R.pr.ps;
    const keys = [['Publicaciones', C.n, P.n], ['Creadores', C.creators, P.creators]];
    const cmp = barChart(el.querySelector('#repCmp'), ['Alcance', 'Reproducciones', 'Interacciones'], [{ label: 'Mes anterior', data: [P.reach, P.views, P.interactions], color: '#F0A47D' }, { label: monthLabel(R.month), data: [C.reach, C.views, C.interactions], color: '#0F4495' }]);
    const sections = () => [
      { title: '1. Resumen ejecutivo', text: execSummary(R).replace(/<[^>]+>/g, ''), table: { head: ['Indicador', 'Mes', 'Mes anterior', 'Diferencia', 'Variación'], body: R.summary } },
      { title: '2. Crecimiento de comunidad', text: 'Crecimiento observado durante el periodo en cuentas institucionales. No se atribuye a creadores.', table: { head: ['Plataforma', 'Seguidores', 'Neto', 'Crec. %', 'Alcance', 'Reproducciones', 'Engagement %'], body: R.platforms.map((r) => r.map((v) => (typeof v === 'number' ? fmt(v, Number.isInteger(v) ? 'int' : 'dec') : v))) } },
      { title: '3. Alcance', text: `Alcance acumulado de ${fmt(C.reach)} en ${C.n} publicaciones; alcance típico por publicación de ${fmt(C.reach_med)}. Suma por publicación, no personas únicas.` },
      { title: '4. Reproducciones', text: `${fmt(C.views)} reproducciones en ${C.videos} videos; un video típico logró ${fmt(C.views_med)}.`, chart: el.querySelector('#repEvo') },
      { title: '5. Engagement', text: `Engagement por alcance de ${fmt(C.er, 'pct')} (${fmt(P.er, 'pct')} el mes anterior).` },
      { title: '6. Producción de contenido', table: { head: ['Formato', 'Publicaciones', 'Alcance típico', 'Engagement %'], body: R.production.map((r) => r.map((v) => (typeof v === 'number' ? fmt(v, Number.isInteger(v) ? 'int' : 'dec') : v))) } },
      { title: '7. Rendimiento de creadores', table: { head: ['Creador', 'Publicaciones', 'Alcance acumulado', 'Alcance por publicación', 'Engagement %'], body: R.cr.slice(0, 10).map((c) => [c.creator.name, String(c.n), fmt(c.reach), fmt(c.reach_med), fmt(c.er, 'pct')]) } },
      { title: '8. Resultados por facultad y unidad', table: { head: ['Unidad', 'Seguidores', 'Crec. %', 'Publicaciones', 'Alcance por publicación', 'Engagement %'], body: R.un.map((u) => [u.unit.name, fmt(u.followers), fmt(u.growthPct, 'pct'), String(u.n), fmt(u.reach_med), fmt(u.er, 'pct')]) } },
      { title: '9. Analítica geográfica', ...(R.geo.length ? { table: { head: ['Cuenta', 'Fecha', 'Principales ciudades'], body: R.geo.map((g) => [g.cuenta, fmtDate(g.fecha), g.ciudades]) } } : { text: 'No disponible: no hay datos de audiencia importados.' }) },
      { title: '10. Mejores publicaciones', table: { head: ['Publicación', 'Plataforma', 'Alcance', 'Reprod.', 'Compartidos', 'Engagement'], body: topN(R.posts, 'reach', 10).map((x) => [x.title, PLATFORMS[x.platform], fmt(x.m.reach), fmt(x.m.views), fmt(x.m.shares), fmt(x.er, 'pct')]) } },
      { title: '11. Comparación con el mes anterior', chart: el.querySelector('#repCmp') },
      { title: '12. Hallazgos', bullets: R.ins.map((i) => `${i.title}: ${i.text} (${i.evidence || ''})`) },
      { title: '13. Recomendaciones', bullets: R.ins.filter((i) => i.rec).map((i) => i.rec).concat(R.ins.some((i) => i.rec) ? [] : ['Los datos del mes no tienen muestra suficiente para recomendaciones sólidas.']) },
    ];
    const demo = R.posts.some((x) => x.source === 'demo');
    el.querySelector('#pdf').onclick = () => { try { exportPDF({ title: `Informe de impacto digital · ${monthLabel(R.month)}`, subtitle: `Universidad UTE · Dirección de Marketing${demo ? ' · CONTIENE DATOS DEMO (FICTICIOS)' : ''}`, period: `${fmtDate(R.p.from)} – ${fmtDate(R.p.to)} · comparado con ${fmtDate(R.prev.from)} – ${fmtDate(R.prev.to)}`, sections: sections(), footer: monthLabel(R.month) }, `informe-ute-${R.month}.pdf`); toast('PDF generado.', 'ok'); } catch (e) { toast(e.message, 'err'); } };
    el.querySelector('#xlsx').onclick = () => { try { exportXLSX([
      { name: 'Resumen', aoa: [['Indicador', 'Mes', 'Mes anterior', 'Diferencia', 'Variación'], ...R.summary] },
      { name: 'Plataformas', aoa: [['Plataforma', 'Seguidores', 'Neto', 'Crec. %', 'Alcance', 'Reproducciones', 'Engagement %'], ...R.platforms] },
      { name: 'Creadores', rows: R.cr.map((c) => ({ creador: c.creator.name, publicaciones: c.n, alcance: c.reach, alcance_mediana: c.reach_med, reproducciones: c.views, interacciones: c.interactions, engagement_pct: numOrNull(c.er), compartidos: c.shares, guardados: c.saves, clics: c.clicks, leads: c.leads })) },
      { name: 'Unidades', rows: R.un.map((u) => ({ unidad: u.unit.name, seguidores: u.followers, crecimiento_neto: u.net, crecimiento_pct: numOrNull(u.growthPct), publicaciones: u.n, alcance: u.reach, alcance_mediana: u.reach_med, engagement_pct: numOrNull(u.er), clics: u.clicks, leads: u.leads })) },
      { name: 'Publicaciones', rows: postsRows(R.posts, ctx) },
      { name: 'Hallazgos', rows: R.ins.map((i) => ({ tipo: i.type, titulo: i.title, texto: i.text, evidencia: i.evidence, recomendacion: i.rec || '' })) },
    ], `informe-ute-${R.month}.xlsx`); toast('Excel generado.', 'ok'); } catch (e) { toast(e.message, 'err'); } };
    el.querySelector('#csv').onclick = () => { exportCSV(postsRows(R.posts, ctx), `publicaciones-ute-${R.month}.csv`); toast('CSV generado.', 'ok'); };
  },
};
function postsRows(posts, ctx) {
  return posts.map((x) => ({ id: x.id, fuente: x.source, plataforma: x.platform, fecha: x.published_at, titulo: x.title, creador: creatorName(ctx.state, x.creator_id), unidad: unitName(ctx.state, x.unit_id), tema: x.topic, formato: x.format,
    alcance: x.m.reach ?? null, impresiones: x.m.impressions ?? null, reproducciones: x.m.views ?? null, me_gusta: x.m.likes ?? null, comentarios: x.m.comments ?? null, compartidos: x.m.shares ?? null, guardados: x.m.saves ?? null,
    interacciones: x.interactions, engagement_pct: numOrNull(x.er), clics: x.m.clicks ?? null, leads: x.m.leads ?? null, fecha_captura: x.captured_at, url: x.url }));
}
function execSummary(R) {
  const C = R.cur.ps, P = R.pr.ps, c = R.cur.com, p = R.pr.com;
  const parts = [];
  if (isNum(c.net)) parts.push(`Las cuentas institucionales sumaron <b>${fmt(c.net)}</b> seguidores netos${isNum(c.pct) ? ` (${fmtSigned(c.pct, 'pct')})` : ''}`);
  if (isNum(C.reach)) { const d = delta(C.reach, P.reach); parts.push(`las ${C.n} publicaciones acumularon <b>${fmtCompact(C.reach)}</b> de alcance${isNum(d.pct) ? ` (${fmtSigned(d.pct, 'pct')} vs mes anterior)` : ''}`); }
  if (isNum(C.er)) parts.push(`con un engagement por alcance de <b>${fmt(C.er, 'pct')}</b>`);
  if (isNum(C.leads)) parts.push(`y ${fmt(C.leads)} leads rastreados`);
  return parts.length ? parts.join(', ') + '.' : 'No hay datos suficientes para el resumen de este mes.';
}
