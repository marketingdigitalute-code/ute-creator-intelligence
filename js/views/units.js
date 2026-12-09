// Facultades y unidades
import { section, esc, table, note, SERIES, isNum, fmt, ICONS, empty } from '../ui/components.js';
import { barChart } from '../ui/charts.js';
import { unitStats, UNIT_TYPES } from '../core/analytics.js';
import { pageHead } from './shared.js';

const IND = [['reach_med', 'Alcance por publicación (mediana)', 'int'], ['er', 'Engagement por alcance', 'pct'], ['growthPct', 'Crecimiento % de seguidores', 'pct'], ['erFollowers', 'Engagement por seguidores', 'pct'],
  ['followers', 'Seguidores', 'int'], ['net', 'Crecimiento neto', 'int'], ['reach', 'Alcance acumulado', 'int'], ['views', 'Reproducciones', 'int'], ['interactions', 'Interacciones', 'int'], ['n', 'Publicaciones', 'int'], ['creators', 'Creadores activos', 'int'], ['clicks', 'Tráfico (clics)', 'int'], ['leads', 'Leads atribuibles', 'int']];

export const units = {
  render(ctx) {
    const all = unitStats(ctx.state, ctx.f, ctx.p, ctx.enriched);
    if (!all.length) return pageHead('Facultades', '', ctx) + empty('No hay unidades', 'Créelas en Configuración.');
    ctx.local.unitSel ??= all.filter((u) => u.n > 0 || isNum(u.followers)).map((u) => u.unit.id);
    ctx.local.unitInd ??= 'reach_med';
    const sel = all.filter((u) => ctx.local.unitSel.includes(u.unit.id));
    const rankOf = (key) => { const v = sel.filter((u) => isNum(u[key])).sort((a, b) => b[key] - a[key]); return (u) => (isNum(u[key]) ? v.indexOf(u) + 1 : null); };
    const rSize = rankOf('followers'), rVol = rankOf('n'), rEff = rankOf('reach_med'), rEr = rankOf('er'), rGr = rankOf('growthPct');
    return `${pageHead('Facultades', 'Compare unidades considerando tamaño de audiencia, volumen de publicaciones y rendimiento del contenido al mismo tiempo.', ctx)}
      <div class="banner binfo">${ICONS.info}<div><b>Ninguna unidad es "la mejor" por tener más seguidores.</b> Una facultad pequeña con alto engagement y buen alcance por publicación puede estar haciendo un mejor trabajo que una cuenta grande. Por eso se muestran tres perspectivas: tamaño, volumen y eficiencia.</div></div>
      <div class="card" style="margin-bottom:14px"><div class="small muted" style="margin-bottom:8px">Unidades a comparar (seleccione dos o más)</div><div class="chips" id="uChips">${all.map((u) => `<button class="chip ${ctx.local.unitSel.includes(u.unit.id) ? 'on' : ''}" data-uid="${esc(u.unit.id)}">${esc(u.unit.name)}</button>`).join('')}</div></div>
      ${sel.length < 2 ? '<p class="muted">Seleccione al menos dos unidades.</p>' : `
      ${section('Ranking por indicador', '', `<div class="card"><div class="fsel" style="max-width:340px;margin-bottom:10px"><label>Indicador</label><select id="uInd">${IND.map(([k, l]) => `<option value="${k}" ${ctx.local.unitInd === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div class="chart"><canvas id="uChart"></canvas></div></div>`)}
      ${section('Tres perspectivas', 'Posición de cada unidad (1 = primera) en cada dimensión.', table([
        { key: 'u', label: 'Unidad', html: (r) => `<b>${esc(r.unit.name)}</b><div class="rank-sub">${esc(UNIT_TYPES[r.unit.type])}</div>` },
        { key: 's', label: 'Puesto en tamaño (seguidores)', get: rSize, kind: 'int' }, { key: 'v', label: 'Puesto en volumen (publicaciones)', get: rVol, kind: 'int' },
        { key: 'e', label: 'Puesto en eficiencia (alcance por publicación)', get: rEff, kind: 'int' }, { key: 'er', label: 'Puesto en conexión (engagement)', get: rEr, kind: 'int' }, { key: 'g', label: 'Puesto en crecimiento %', get: rGr, kind: 'int' },
      ], sel))}
      ${section('Tabla comparativa completa', '', `<div class="card">${table([
        { key: 'u', label: 'Unidad', get: (r) => r.unit.name },
        { key: 'followers', label: 'Seguidores', get: (r) => r.followers, kind: 'int', info: 'followers' }, { key: 'net', label: 'Crec. neto', get: (r) => r.net, kind: 'int', info: 'net' },
        { key: 'growthPct', label: 'Crec. %', get: (r) => r.growthPct, kind: 'pct', info: 'growth_pct' }, { key: 'reach', label: 'Alcance', get: (r) => r.reach, kind: 'int' },
        { key: 'views', label: 'Reprod.', get: (r) => r.views, kind: 'int' }, { key: 'interactions', label: 'Interacciones', get: (r) => r.interactions, kind: 'int' },
        { key: 'er', label: 'Engagement', get: (r) => r.er, kind: 'pct', info: 'er_reach' }, { key: 'n', label: 'Publicaciones', get: (r) => r.n, kind: 'int' },
        { key: 'creators', label: 'Creadores', get: (r) => r.creators, kind: 'int' }, { key: 'clicks', label: 'Tráfico', get: (r) => r.clicks, kind: 'int', info: 'clicks' }, { key: 'leads', label: 'Leads', get: (r) => r.leads, kind: 'int', info: 'leads' },
      ], sel, { sort: 'reach' })}${note('Seguidores y crecimiento se calculan solo con cuentas institucionales de cada unidad. Las métricas de contenido incluyen todas las publicaciones asignadas a la unidad, también las de creadores.')}</div>`)}`}`;
  },
  after(el, ctx) {
    el.querySelector('#uChips')?.addEventListener('click', (e) => { const b = e.target.closest('[data-uid]'); if (!b) return; const s = new Set(ctx.local.unitSel); s.has(b.dataset.uid) ? s.delete(b.dataset.uid) : s.add(b.dataset.uid); ctx.local.unitSel = [...s]; ctx.rerender(); });
    el.querySelector('#uInd')?.addEventListener('change', (e) => { ctx.local.unitInd = e.target.value; ctx.rerender(); });
    const c = el.querySelector('#uChart'); if (!c) return;
    const [k, l, kind] = IND.find((x) => x[0] === ctx.local.unitInd);
    const sel = unitStats(ctx.state, ctx.f, ctx.p, ctx.enriched).filter((u) => ctx.local.unitSel.includes(u.unit.id) && isNum(u[k])).sort((a, b) => b[k] - a[k]);
    barChart(c, sel.map((u) => u.unit.name.replace(' (DEMO)', '').replace('Facultad de ', '')), [{ label: l, data: sel.map((u) => u[k]), backgroundColor: sel.map((_, i) => SERIES[i % SERIES.length]) }], { kind, horizontal: true });
  },
};
