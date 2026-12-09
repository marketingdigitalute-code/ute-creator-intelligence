// Inicio / Resumen ejecutivo + Inteligencia de Marketing
import { kpiCard, section, tabs, esc, ICONS, info, avatar, fmt, fmtCompact, isNum, table, empty, note, PLAT_COLOR, SERIES } from '../ui/components.js';
import { lineChart, barChart } from '../ui/charts.js';
import { compareKpis, monthlySeries, filterPosts, groupStats, creatorStats, unitStats, topN, PLATFORMS, RANKINGS } from '../core/analytics.js';
import { monthLabel, endOfMonth } from '../core/metrics.js';
import { generateInsights } from '../core/insights.js';
import { story, coverageNote, postRow, bindPostClicks, bindTabs, periodTxt, legendHtml, unitName } from './shared.js';

const GROUPS = [['principales', 'Principales'], ['comunidad', 'Comunidad'], ['visibilidad', 'Visibilidad'], ['interaccion', 'Interacción'], ['produccion', 'Producción'], ['impacto', 'Impacto institucional']];

function kpiSet(group, k) {
  const c = k.cur.ps, p = k.prev.ps, cc = k.cur.com, pc = k.prev.com;
  const comLabel = k.cur.creatorFiltered ? ' (no atribuible al creador)' : '';
  const comFoot = k.cur.creatorFiltered ? 'Los seguidores son de las cuentas oficiales; no se reparten entre creadores.' : `Cuentas oficiales con dato: ${cc.accountsWithData} de ${cc.accounts}. Suma de cuentas: una persona puede seguir varias.`;
  const sets = {
    comunidad: [
      { key: 'followers_start', cur: cc.start, prev: pc.start, foot: comFoot, label: 'Seguidores iniciales' + comLabel },
      { key: 'followers_end', cur: cc.end, prev: pc.end, story: story('followers_end', cc.end, pc.end), foot: comFoot, label: 'Seguidores actuales' + comLabel },
      { key: 'gained', cur: cc.gained, prev: pc.gained }, { key: 'lost', cur: cc.lost, prev: pc.lost, inverse: true },
      { key: 'net', cur: cc.net, prev: pc.net, story: story('net', cc.net, pc.net), foot: 'Crecimiento observado durante el periodo; no se atribuye a una causa.' },
      { key: 'growth_pct', cur: cc.pct, prev: pc.pct, kind: 'pct' },
    ],
    visibilidad: [
      { key: 'reach', label: 'Alcance acumulado', cur: c.reach, prev: p.reach, story: story('reach', c.reach, p.reach), foot: coverageNote(c.reachCov), compact: true, tipExtra: 'Suma del alcance de cada publicación del periodo. No son personas únicas.' },
      { key: 'reach_avg', cur: c.reach_avg, prev: p.reach_avg },
      { key: 'impressions', cur: c.impressions, prev: p.impressions, foot: coverageNote(c.impressionsCov), compact: true },
      { key: 'views', cur: c.views, prev: p.views, story: story('views', c.views, p.views), foot: coverageNote(c.viewsCov, 'publicaciones'), compact: true },
      { key: 'views_avg', cur: c.views_avg, prev: p.views_avg, foot: `${c.videos} videos en el periodo.` },
    ],
    interaccion: [
      { key: 'interactions', cur: c.interactions, prev: p.interactions, story: story('interactions', c.interactions, p.interactions), compact: true },
      { key: 'likes', cur: c.likes, prev: p.likes, compact: true }, { key: 'comments', cur: c.comments, prev: p.comments },
      { key: 'shares', cur: c.shares, prev: p.shares }, { key: 'saves', cur: c.saves, prev: p.saves, foot: coverageNote(c.savesCov) },
      { key: 'er_reach', cur: c.er, prev: p.er, kind: 'pct', story: story('er_reach', c.er, p.er), foot: coverageNote(c.erCov) },
    ],
    produccion: [
      { key: 'creators_active', cur: c.creators, prev: p.creators }, { key: 'posts', cur: c.n, prev: p.n, story: story('posts', c.n, p.n) },
      { label: 'Videos publicados', key: 'views', cur: c.videos, prev: p.videos, tipExtra: 'Incluye reels, videos y TikToks.' },
      { label: 'Carruseles publicados', key: 'posts', cur: c.carruseles, prev: p.carruseles },
      { label: 'Reels y TikToks publicados', key: 'posts', cur: c.shortvideo, prev: p.shortvideo },
    ],
    impacto: [
      { key: 'website_clicks', cur: cc.website_clicks, prev: pc.website_clicks, foot: 'Dato de cuenta. TikTok no lo entrega en sus reportes estándar.' },
      { key: 'profile_visits', cur: cc.profile_visits, prev: pc.profile_visits, foot: 'Dato de cuenta (registros de seguidores).' },
      { key: 'leads', cur: c.leads, prev: p.leads, story: story('leads', c.leads, p.leads), foot: coverageNote(c.leadsCov) + ' Solo cuenta leads con rastreo.' },
      { key: 'conversions', cur: c.conversions, prev: p.conversions, foot: 'Requiere rastreo de conversión (CRM/UTM).' },
      { label: 'Interacciones con contenidos institucionales', key: 'interactions', cur: c.institutional_interactions, prev: p.institutional_interactions, tipExtra: 'Solo publicaciones de cuentas institucionales.' },
    ],
  };
  sets.principales = [sets.comunidad[1], sets.comunidad[4], sets.visibilidad[0], sets.visibilidad[3], sets.interaccion[0], sets.interaccion[5], sets.produccion[1], sets.impacto[2]];
  return sets[group];
}

export const overview = {
  render(ctx) {
    const k = compareKpis(ctx.state, ctx.f, ctx.p, ctx.enriched);
    ctx.local.kpiGroup ??= 'principales'; ctx.local.evoMetric ??= 'reach'; ctx.local.featMetric ??= 'reach';
    const posts = filterPosts(ctx.enriched, ctx.f, ctx.p);
    const hasAny = ctx.state.posts.length || ctx.state.account_snapshots.length;
    if (!hasAny) return `<div class="page-head"><div><h1>Resumen ejecutivo</h1></div></div>${empty('Todavía no hay datos', 'Cargue sus reportes de Instagram, Facebook y TikTok para ver el resumen ejecutivo.', '<a class="btn primary" href="#importacion">Ir a Importación de datos</a>')}`;
    const ins = generateInsights(ctx.state, ctx.f, ctx.p, ctx.enriched).filter((i) => i.type !== 'aviso').slice(0, 4);
    const creators = creatorStats(ctx.state, ctx.f, ctx.p, ctx.enriched).filter((c) => c.n >= 2 && isNum(c.reach_med)).sort((a, b) => b.reach_med - a.reach_med).slice(0, 5);
    const units = unitStats(ctx.state, ctx.f, ctx.p, ctx.enriched).filter((u) => u.n > 0 || isNum(u.followers));
    const plats = groupStats(posts, (x) => x.platform);
    return `
    <div class="page-head"><div><h1>Resumen ejecutivo</h1></div><div class="row"><span class="badge">${posts.length} publicaciones</span></div></div>

    ${section('Indicadores', '', `<div style="margin-bottom:14px">${tabs('kpig', GROUPS, ctx.local.kpiGroup)}</div><div class="grid g4">${kpiSet(ctx.local.kpiGroup, k).map(kpiCard).join('')}</div>`)}

    ${section('Hallazgos clave', '', `<div class="grid g2 compact-ins">${ins.slice(0, 4).map(insightCard).join('') || '<p class="muted">No hay conclusiones con muestra suficiente.</p>'}</div><p style="margin-top:12px"><a class="btn sm" href="#inteligencia">Ver todos →</a></p>`)}

    <div class="grid g2">
      ${section('Top creadores', 'Ordenado por alcance típico por publicación (mediana), no por volumen.', `<div class="card"><div class="rank">${creators.length ? creators.map((c, i) => `<a class="rank-row" href="#creadores" style="text-decoration:none;color:inherit"><div class="rank-n">${i + 1}</div>${avatar(c.creator)}<div><div class="rank-title">${esc(c.creator.name)}</div><div class="rank-sub">${c.n} publicaciones · ${fmtCompact(c.reach)} alcance acumulado</div></div><div class="rank-val">${fmtCompact(c.reach_med)}<small>por publicación</small></div></a>`).join('') : '<p class="muted">Sin creadores con 2 o más publicaciones en el periodo.</p>'}</div></div>`)}
      ${section('Top publicaciones', '', `<div class="card"><div style="margin-bottom:8px">${tabs('feat', [['reach', 'Alcance'], ['views', 'Reproducciones'], ['shares', 'Compartidos'], ['er', 'Engagement']], ctx.local.featMetric)}</div><div class="rank" id="featList">${topN(posts, ctx.local.featMetric, 5).map((x, i) => postRow(x, i, ctx.local.featMetric, ctx)).join('') || '<p class="muted">Sin publicaciones con este dato.</p>'}</div></div>`)}
    </div>

    ${section('Evolución 12 meses', '', `<div class="card"><div class="row between" style="margin-bottom:10px">${tabs('evo', [['reach', 'Alcance'], ['views', 'Reproducciones'], ['interactions', 'Interacciones'], ['er', 'Engagement'], ['followers', 'Seguidores'], ['net', 'Crecimiento neto']], ctx.local.evoMetric)}<span class="small muted" id="evoNote"></span></div><div class="chart lg"><canvas id="evoChart"></canvas></div></div>`)}

    ${section('Plataformas', 'Cada red mide de forma distinta: úsela como orientación, no como equivalencia exacta.', `<div class="grid g3">
      <div class="card"><h3>Alcance acumulado ${info('reach')}</h3><div class="chart sm"><canvas id="platReach"></canvas></div></div>
      <div class="card"><h3>Reproducciones ${info('views')}</h3><div class="chart sm"><canvas id="platViews"></canvas></div></div>
      <div class="card"><h3>Engagement por alcance ${info('er_reach')}</h3><div class="chart sm"><canvas id="platEr"></canvas></div></div></div>
      <details class="more" style="margin-top:10px"><summary>${ICONS.chart}<span>Ver tabla por plataforma</span></summary><div class="more-body">${table([{ key: 'p', label: 'Plataforma', get: (r) => PLATFORMS[r.key] }, { key: 'n', label: 'Publicaciones', get: (r) => r.n, kind: 'int' }, { key: 'reach_med', label: 'Alcance por publicación (mediana)', get: (r) => r.reach_med, kind: 'int', info: 'per_post' }, { key: 'views_med', label: 'Reproducciones por video (mediana)', get: (r) => r.views_med, kind: 'int' }, { key: 'shares', label: 'Compartidos', get: (r) => r.shares, kind: 'int' }, { key: 'saves', label: 'Guardados', get: (r) => r.saves, kind: 'int' }], plats)}</div></details>`)}

    ${section('Facultades y unidades', 'Tamaño, volumen y eficiencia juntos: ninguna unidad es "la mejor" solo por tener más seguidores.', table([
      { key: 'u', label: 'Unidad', get: (r) => r.unit.name }, { key: 'followers', label: 'Seguidores', get: (r) => r.followers, kind: 'int', info: 'followers' },
      { key: 'growthPct', label: 'Crecimiento', get: (r) => r.growthPct, kind: 'pct', info: 'growth_pct' }, { key: 'n', label: 'Publicaciones', get: (r) => r.n, kind: 'int' },
      { key: 'reach_med', label: 'Alcance por publicación', get: (r) => r.reach_med, kind: 'int', info: 'per_post', bar: true }, { key: 'er', label: 'Engagement por alcance', get: (r) => r.er, kind: 'pct', info: 'er_reach' }], units, { sort: 'reach_med', max: 5 }) + `<p style="margin-top:10px"><a class="btn sm" href="#unidades">Ver las ${units.length} unidades →</a></p>`)}`;
  },
  after(el, ctx) {
    if (!el.querySelector('#evoChart')) return;
    bindTabs(el, 'kpig', (t) => { ctx.local.kpiGroup = t; ctx.rerender(); });
    bindTabs(el, 'evo', (t) => { ctx.local.evoMetric = t; ctx.rerender(); });
    bindTabs(el, 'feat', (t) => { ctx.local.featMetric = t; ctx.rerender(); });
    bindPostClicks(el, ctx);
    const [y, m] = ctx.p.to.split('-').map(Number);
    const from = `${new Date(y, m - 12, 1).getFullYear()}-${String(new Date(y, m - 12, 1).getMonth() + 1).padStart(2, '0')}-01`;
    const series = monthlySeries(ctx.state, ctx.f, { from, to: endOfMonth(y, m - 1) }, ctx.enriched);
    const mk = ctx.local.evoMetric;
    const labels = series.map((s) => monthLabel(s.month));
    const kind = mk === 'er' ? 'pct' : 'int';
    const lbl = { reach: 'Alcance acumulado', views: 'Reproducciones', interactions: 'Interacciones', er: 'Engagement por alcance', followers: 'Seguidores (cuentas institucionales)', net: 'Crecimiento neto' }[mk];
    if (mk === 'followers') {
      const ds = Object.keys(PLATFORMS).map((pl) => ({ label: PLATFORMS[pl], data: series.map((s) => s.followersByPlat[pl] ?? null), color: PLAT_COLOR[pl] })).filter((d) => d.data.some((v) => v !== null));
      lineChart(el.querySelector('#evoChart'), labels, ds);
      el.querySelector('#evoNote').textContent = 'Valor al cierre de cada mes, por plataforma.';
    } else if (mk === 'net') {
      barChart(el.querySelector('#evoChart'), labels, [{ label: lbl, data: series.map((s) => s.net), color: '#0F4495' }]);
    } else {
      lineChart(el.querySelector('#evoChart'), labels, [{ label: lbl, data: series.map((s) => s[mk]), color: '#D97745' }], { kind, area: true });
      el.querySelector('#evoNote').textContent = mk === 'reach' ? 'Publicaciones agrupadas por mes de publicación.' : '';
    }
    const posts = filterPosts(ctx.enriched, ctx.f, ctx.p);
    const plats = groupStats(posts, (x) => x.platform);
    const L = plats.map((p) => PLATFORMS[p.key]), C = plats.map((p) => PLAT_COLOR[p.key]);
    barChart(el.querySelector('#platReach'), L, [{ label: 'Alcance', data: plats.map((p) => p.reach), backgroundColor: C }]);
    barChart(el.querySelector('#platViews'), L, [{ label: 'Reproducciones', data: plats.map((p) => p.views), backgroundColor: C }]);
    barChart(el.querySelector('#platEr'), L, [{ label: 'Engagement', data: plats.map((p) => p.er), backgroundColor: C }], { kind: 'pct' });
  },
};

const ICON_BY = { hallazgo: 'bulb', dato: 'chart', alerta: 'alert', aviso: 'info' };
export function insightCard(i) {
  const tip = esc(JSON.stringify({ t: '', w: [i.text, i.evidence].filter(Boolean).join(' · ') }));
  return `<div class="insight ${i.type}"><div class="ic">${ICONS[ICON_BY[i.type]]}</div><div><h3>${esc(i.title)} <span class="info" tabindex="0" role="button" aria-label="Detalle y evidencia" data-tip='${tip}'>i</span></h3>${i.rec ? `<div class="rec">→ ${esc(i.rec)}</div>` : `<p class="small muted" style="margin:4px 0 0">${esc(i.text)}</p>`}</div></div>`;
}

export const intelligence = {
  render(ctx) {
    const ins = generateInsights(ctx.state, ctx.f, ctx.p, ctx.enriched);
    const recs = ins.filter((i) => i.rec);
    const order = ['aviso', 'alerta', 'hallazgo', 'dato'];
    const by = (t) => ins.filter((i) => i.type === t);
    return `<div class="page-head"><div><h1>Hallazgos</h1><p>Reglas explícitas sobre los datos del periodo: se reporta una diferencia solo con 5+ publicaciones por grupo, 15+ en el periodo y más de 15 % de diferencia, comparando dentro de la misma plataforma. Las acciones son hipótesis a probar.</p></div><span class="badge">${periodTxt(ctx.p)}</span></div>
      ${recs.length ? section('Acciones', '', `<div class="grid g2">${recs.map((r) => `<div class="insight hallazgo"><div class="ic">${ICONS.bulb}</div><div><h3>${esc(r.rec)} <span class="info" tabindex="0" role="button" data-tip='${esc(JSON.stringify({ t: '', w: [r.text, r.evidence].filter(Boolean).join(' · ') }))}'>i</span></h3></div></div>`).join('')}</div>`) : ''}
      ${order.filter((t) => by(t).length).map((t) => section({ aviso: 'Avisos', alerta: 'Alertas', hallazgo: 'Hallazgos', dato: 'Datos clave' }[t], '', `<div class="grid g2">${by(t).map(insightCard).join('')}</div>`)).join('')}`;
  },
};
