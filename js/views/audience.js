// Analítica de audiencias (geografía y demografía)
import { section, tabs, esc, info, table, note, platBadge, PLAT_COLOR, SERIES, isNum, fmt, ICONS, empty, fmtDate } from '../ui/components.js';
import { barChart, doughnut } from '../ui/charts.js';
import { audienceData, PLATFORMS } from '../core/analytics.js';
import { EC_PROVINCES, EC_VIEWBOX } from '../data/ecuador-map.js';
import { pageHead, bindTabs } from './shared.js';

const CITY_PROV = { quito: 'Pichincha', sangolqui: 'Pichincha', cayambe: 'Pichincha', machachi: 'Pichincha', conocoto: 'Pichincha', cumbaya: 'Pichincha', tumbaco: 'Pichincha', guayaquil: 'Guayas', duran: 'Guayas', milagro: 'Guayas', daule: 'Guayas', samborondon: 'Guayas', cuenca: 'Azuay', 'santo domingo': 'Santo Domingo de los Tsáchilas', ambato: 'Tungurahua', latacunga: 'Cotopaxi', ibarra: 'Imbabura', otavalo: 'Imbabura', riobamba: 'Chimborazo', manta: 'Manabí', portoviejo: 'Manabí', loja: 'Loja', machala: 'El Oro', esmeraldas: 'Esmeraldas', quevedo: 'Los Ríos', babahoyo: 'Los Ríos', tulcan: 'Carchi', puyo: 'Pastaza', tena: 'Napo', 'nueva loja': 'Sucumbíos', 'lago agrio': 'Sucumbíos', coca: 'Orellana', 'francisco de orellana': 'Orellana', macas: 'Morona Santiago', zamora: 'Zamora Chinchipe', azogues: 'Cañar', guaranda: 'Bolívar', 'santa elena': 'Santa Elena', 'la libertad': 'Santa Elena', salinas: 'Santa Elena', 'puerto ayora': 'Galápagos', 'puerto baquerizo moreno': 'Galápagos' };
const N = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const PROV_BY_NORM = Object.fromEntries(Object.keys(EC_PROVINCES).concat(['Galápagos']).map((p) => [N(p), p]));
function provinceOf(cityKey) {
  const parts = String(cityKey).split(',').map((x) => x.trim());
  if (parts[1]) { const p = PROV_BY_NORM[N(parts[1]).replace(/ province$/, '').replace(/^provincia de /, '')]; if (p) return p; }
  return CITY_PROV[N(parts[0])] || null;
}
const AGE_ORDER = ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'];

export const audience = {
  render(ctx) {
    ctx.local.audType ??= 'seguidores';
    const data = audienceData(ctx.state, ctx.f, ctx.local.audType);
    const accs = Object.values(data);
    if (!ctx.local.audAcc || !data[ctx.local.audAcc]) ctx.local.audAcc = accs[0]?.account.id;
    const head = pageHead('Audiencias', 'Quién ve e interactúa con nuestro contenido: geografía y demografía, solo con datos que entregan las plataformas.', ctx);
    const typeTabs = `<div class="row" style="margin-bottom:14px">${tabs('audType', [['seguidores', 'Seguidores'], ['interaccion', 'Personas que interactuaron'], ['alcanzada', 'Personas alcanzadas']], ctx.local.audType)}</div>`;
    const warn = `<div class="banner binfo">${ICONS.info}<div><b>${ctx.local.audType === 'seguidores' ? 'Estos son datos de seguidores, no de las personas alcanzadas.' : 'Estos datos describen a quienes ' + (ctx.local.audType === 'interaccion' ? 'interactuaron' : 'vieron el contenido') + ', no a los seguidores.'}</b> Las plataformas solo entregan la foto más reciente (Instagram: semana o mes; TikTok: últimos 60 días), por eso conviene importarla cada mes para construir histórico. Instagram oculta la demografía de cuentas con menos de 100 seguidores.</div></div>`;
    if (!accs.length) return head + typeTabs + warn + empty('No hay datos de audiencia para estos filtros', 'Importe el archivo de audiencias o cambie el tipo de audiencia. Si la plataforma no entrega el dato, aparecerá como "No disponible".', '<a class="btn primary" href="#importacion">Importar audiencias</a>');
    const a = data[ctx.local.audAcc];
    const dim = (k) => (a.dims.get(k) || []).filter((r) => isNum(r.value_pct)).sort((x, y) => y.value_pct - x.value_pct);
    const cities = dim('ciudad'), countries = dim('pais'), ages = dim('edad').sort((x, y) => AGE_ORDER.indexOf(x.key) - AGE_ORDER.indexOf(y.key)), genders = dim('genero'), ag = dim('edad_genero'), provs = dim('provincia');
    const NAcard = (t, why) => `<div class="card"><h3>${t}</h3><p class="na-txt" style="margin-top:8px">No disponible</p><p class="small muted">${why}</p></div>`;
    const platNoCity = a.account.platform === 'tiktok' ? 'Todavía no hay ciudades ni edades de esta cuenta: llegan al conectar TikTok y con al menos 100 seguidores.' : 'No se ha importado esta dimensión para la cuenta.';
    return head + typeTabs + warn + `
      <div class="card" style="margin-bottom:14px"><div class="row between"><div class="fsel" style="min-width:280px"><label>Cuenta analizada</label><select id="audAcc">${accs.map((x) => `<option value="${esc(x.account.id)}" ${x.account.id === a.account.id ? 'selected' : ''}>${esc(PLATFORMS[x.account.platform])} · ${esc(x.account.handle)}</option>`).join('')}</select></div>
      <span class="small muted">Dato al ${fmtDate(a.date)} · ${platBadge(a.account.platform)}</span></div></div>
      ${section('Geografía', '', `<div class="grid g2">
        ${cities.length || provs.length ? `<div class="card"><h3>Mapa del Ecuador por provincia <span class="info" tabindex="0" data-tip='${esc(JSON.stringify({ t: '', w: provs.length ? 'Porcentaje por provincia reportado por la plataforma.' : 'Estimado sumando las ciudades reportadas por la plataforma. Las ciudades fuera del top que entrega la red no se incluyen.' }))}'>i</span></h3><div class="map" id="ecMap"></div><div class="legend" id="mapLegend"></div></div>` : NAcard('Mapa del Ecuador', platNoCity)}
        <div class="card"><h3>Ranking de ciudades</h3>${cities.length ? table([{ key: 'k', label: 'Ciudad', get: (r) => r.key }, { key: 'p', label: 'Provincia', get: (r) => provinceOf(r.key) || '—' }, { key: 'v', label: '% de la audiencia', get: (r) => r.value_pct, kind: 'pct', bar: true }], cities.slice(0, 12)) : `<p class="na-txt">No disponible</p><p class="small muted">${platNoCity}</p>`}</div>
        ${countries.length ? `<div class="card"><h3>Países</h3><div class="chart sm"><canvas id="cty"></canvas></div></div>` : NAcard('Países', 'No se ha importado esta dimensión.')}
      </div>`)}
      ${section('Demografía', '', `<div class="grid g3">
        ${ages.length ? `<div class="card span2"><h3>Distribución por edad</h3><div class="chart sm"><canvas id="age"></canvas></div></div>` : NAcard('Distribución por edad', platNoCity)}
        ${genders.length ? `<div class="card"><h3>Distribución por género</h3><div class="chart sm"><canvas id="gen"></canvas></div></div>` : NAcard('Distribución por género', 'No se ha importado esta dimensión.')}
        ${ag.length ? `<div class="card span2"><h3>Edad y género combinados</h3><div class="chart sm"><canvas id="ag"></canvas></div></div>` : NAcard('Edad y género combinados', 'Las APIs de Meta entregan edad y género por separado; la combinación solo está disponible si su reporte la incluye.')}
      </div>`)}
      ${section('Comparación entre cuentas y plataformas', 'Misma dimensión, distintas cuentas. Cada valor es el porcentaje dentro de su propia audiencia.', compareTable(data))}`;
  },
  after(el, ctx) {
    bindTabs(el, 'audType', (t) => { ctx.local.audType = t; ctx.local.audAcc = null; ctx.rerender(); });
    el.querySelector('#audAcc')?.addEventListener('change', (e) => { ctx.local.audAcc = e.target.value; ctx.rerender(); });
    const data = audienceData(ctx.state, ctx.f, ctx.local.audType); const a = data[ctx.local.audAcc]; if (!a) return;
    const dim = (k) => (a.dims.get(k) || []).filter((r) => isNum(r.value_pct));
    const ages = dim('edad').sort((x, y) => AGE_ORDER.indexOf(x.key) - AGE_ORDER.indexOf(y.key));
    if (el.querySelector('#age')) barChart(el.querySelector('#age'), ages.map((r) => r.key), [{ label: '% de la audiencia', data: ages.map((r) => r.value_pct), color: '#0F4495' }], { kind: 'pct' });
    const g = dim('genero'); if (el.querySelector('#gen')) doughnut(el.querySelector('#gen'), g.map((r) => r.key), g.map((r) => r.value_pct), ['#D97745', '#0F4495', '#9A958E']);
    const c = dim('pais').sort((x, y) => y.value_pct - x.value_pct).slice(0, 8); if (el.querySelector('#cty')) barChart(el.querySelector('#cty'), c.map((r) => r.key), [{ label: '%', data: c.map((r) => r.value_pct), color: '#D97745' }], { kind: 'pct', horizontal: true });
    const ag = dim('edad_genero');
    if (el.querySelector('#ag')) { const keys = [...new Set(ag.map((r) => r.key.split('|')[0]))]; const gs = [...new Set(ag.map((r) => r.key.split('|')[1]))]; barChart(el.querySelector('#ag'), keys, gs.map((gg, i) => ({ label: gg, data: keys.map((k) => ag.find((r) => r.key === `${k}|${gg}`)?.value_pct ?? null), color: SERIES[i] })), { kind: 'pct' }); }
    // Mapa
    const box = el.querySelector('#ecMap');
    if (box) {
      const provs = dim('provincia'); const byProv = {};
      if (provs.length) for (const r of provs) byProv[PROV_BY_NORM[N(r.key)] || r.key] = r.value_pct;
      else for (const r of dim('ciudad')) { const p = provinceOf(r.key); if (p) byProv[p] = (byProv[p] || 0) + r.value_pct; }
      const max = Math.max(...Object.values(byProv), 1);
      const color = (v) => (isNum(v) ? `rgba(15,68,149,${0.15 + 0.85 * (v / max)})` : '#E9E6E1');
      box.innerHTML = `<svg viewBox="${EC_VIEWBOX}" role="img" aria-label="Mapa del Ecuador con la audiencia por provincia">${Object.entries(EC_PROVINCES).map(([name, d]) => `<path d="${d}" fill="${color(byProv[name])}" data-tip='${esc(JSON.stringify({ t: name, w: isNum(byProv[name]) ? `${fmt(byProv[name], 'pct')} de la audiencia` : 'Sin dato reportado' }))}'></path>`).join('')}</svg>`;
      const top = Object.entries(byProv).sort((x, y) => y[1] - x[1]).slice(0, 4);
      el.querySelector('#mapLegend').innerHTML = top.map(([n, v]) => `<span><i class="dot" style="background:${color(v)}"></i>${esc(n)} ${fmt(v, 'pct')}</span>`).join('') + (byProv['Galápagos'] ? `<span>Galápagos ${fmt(byProv['Galápagos'], 'pct')} (no dibujada)</span>` : '');
    }
  },
};

function compareTable(data) {
  const accs = Object.values(data); if (accs.length < 2) return '<p class="muted small">Se necesitan al menos dos cuentas con datos de audiencia.</p>';
  const rows = [];
  for (const dimKey of ['genero', 'edad']) {
    const keys = [...new Set(accs.flatMap((a) => (a.dims.get(dimKey) || []).map((r) => r.key)))].sort((x, y) => AGE_ORDER.indexOf(x) - AGE_ORDER.indexOf(y));
    for (const k of keys) rows.push({ l: `${dimKey === 'genero' ? 'Género' : 'Edad'}: ${k}`, v: Object.fromEntries(accs.map((a) => [a.account.id, (a.dims.get(dimKey) || []).find((r) => r.key === k)?.value_pct ?? null])) });
  }
  const topCity = { l: 'Ciudad principal', txt: Object.fromEntries(accs.map((a) => { const c = (a.dims.get('ciudad') || []).sort((x, y) => y.value_pct - x.value_pct)[0]; return [a.account.id, c ? `${c.key} (${fmt(c.value_pct, 'pct')})` : 'No disponible']; })) };
  return `<div class="card">${table([{ key: 'l', label: 'Dimensión', get: (r) => r.l }, ...accs.map((a) => ({ key: a.account.id, label: `${PLATFORMS[a.account.platform]} ${a.account.handle}`, get: (r) => r.v[a.account.id], kind: 'pct' }))], rows)}
    <div class="table-wrap"><table><tbody><tr><td><b>${topCity.l}</b></td>${accs.map((a) => `<td>${esc(topCity.txt[a.account.id])}</td>`).join('')}</tr></tbody></table></div></div>`;
}
