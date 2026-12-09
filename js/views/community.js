// Crecimiento de comunidad
import { section, tabs, esc, info, table, kpiCard, note, platBadge, PLAT_COLOR, SERIES, isNum, empty, toast } from '../ui/components.js';
import { lineChart, barChart } from '../ui/charts.js';
import { communityStats, PLATFORMS, snapsByAccount, unitStats } from '../core/analytics.js';
import { accountGrowth, monthLabel, fmtDate } from '../core/metrics.js';
import { pageHead, story, bindTabs, unitName, creatorName } from './shared.js';
import { median } from '../core/metrics.js';

// Curvas de evolución por cuenta (todo el histórico disponible, sin depender del periodo).
const EVO = {
  followers: ['Seguidores', 'int'], net: ['Crecimiento neto mensual', 'int'], growth: ['Crecimiento % mensual', 'pct'],
  account_reach: ['Alcance de la cuenta', 'int'], profile_visits: ['Visitas al perfil', 'int'],
  posts: ['Publicaciones por mes', 'int'], post_reach: ['Alcance de sus publicaciones', 'int'], idx: ['Impacto típico de sus publicaciones', 'dec'],
};
const EVO_COLORS = ['#0F4495', '#E8561E', '#2F7D5B', '#8E5BB5', '#D6457A', '#5B8DD6', '#B8860B', '#292929'];
function evoSeries(ctx, accIds, metric, range, base100) {
  const snaps = snapsByAccount(ctx.state);
  const months = new Set();
  const per = accIds.map((id) => {
    const ss = [...(snaps.get(id) || [])].sort((a, b) => a.date.localeCompare(b.date));
    const byM = new Map(); for (const x of ss) byM.set(x.date.slice(0, 7), x); // último registro del mes
    const ps = ctx.enriched.filter((x) => x.account_id === id);
    const pm = new Map(); for (const x of ps) { const k = x.published_at.slice(0, 7); if (!pm.has(k)) pm.set(k, []); pm.get(k).push(x); }
    [...byM.keys(), ...pm.keys()].forEach((k) => months.add(k));
    return { id, byM, pm };
  });
  let mk = [...months].sort();
  if (range !== 'all') mk = mk.slice(-Number(range));
  const val = (o, k, i) => {
    const sn = o.byM.get(k), prevK = i > 0 ? mk[i - 1] : null, prev = prevK ? o.byM.get(prevK) : null;
    if (metric === 'followers') return isNum(sn?.followers) ? sn.followers : null;
    if (metric === 'net') return isNum(sn?.gained) && isNum(sn?.lost) ? sn.gained - sn.lost : isNum(sn?.followers) && isNum(prev?.followers) ? sn.followers - prev.followers : null;
    if (metric === 'growth') return isNum(sn?.followers) && isNum(prev?.followers) && prev.followers ? ((sn.followers - prev.followers) / prev.followers) * 100 : null;
    if (metric === 'account_reach' || metric === 'profile_visits') return isNum(sn?.[metric]) ? sn[metric] : null;
    const xs = o.pm.get(k) || [];
    if (metric === 'posts') return xs.length || (o.byM.has(k) ? 0 : null);
    if (metric === 'post_reach') { const v = xs.map((x) => x.m.reach).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) : null; }
    if (metric === 'idx') { const v = xs.map((x) => x.idx).filter(isNum); return v.length >= 3 ? median(v) : null; }
    return null;
  };
  const ds = per.map((o, i) => {
    let data = mk.map((k, j) => val(o, k, j));
    if (base100) { const b = data.find((v) => isNum(v) && v !== 0); data = data.map((v) => (isNum(v) && b ? (v / b) * 100 : null)); }
    const a = ctx.state.accounts.find((x) => x.id === o.id);
    return { label: `${PLATFORMS[a.platform]} · ${a.handle}`, color: EVO_COLORS[i % EVO_COLORS.length], data, pointRadius: mk.length < 16 ? 3 : 0, spanGaps: metric === 'idx' || metric === 'posts' };
  });
  return { labels: mk.map(monthLabel), ds };
}


const BUCKETS = [['mes', 'Mensual'], ['trimestre', 'Trimestral'], ['semestre', 'Semestral'], ['anio', 'Anual']];
const bucketOf = (date, b) => { const y = date.slice(0, 4), m = Number(date.slice(5, 7)); return b === 'mes' ? date.slice(0, 7) : b === 'trimestre' ? `${y} T${Math.ceil(m / 3)}` : b === 'semestre' ? `${y} S${m <= 6 ? 1 : 2}` : y; };

export const community = {
  render(ctx) {
    ctx.local.comBucket ??= 'mes';
    const owner = 'institucional';
    if (ctx.f.creator !== 'all') return pageHead('Histórico de cuentas', '', ctx) + empty('Los seguidores no se atribuyen a creadores', 'Son de las cuentas oficiales de la UTE y sus facultades. Quite el filtro de creador para ver la comunidad, o vea lo que generó cada creador en Creadores.', '<a class="btn primary" href="#creadores">Ir a Creadores</a>');
    const cur = communityStats(ctx.state, ctx.f, ctx.p, owner), prev = communityStats(ctx.state, ctx.f, ctx.prev, owner);
    if (!cur.rows.length) return pageHead('Histórico de cuentas', '', ctx) + empty('Sin cuentas para estos filtros', 'Importe registros de seguidores o cambie los filtros.', '<a class="btn primary" href="#importacion">Importar seguidores</a>');
    const platCards = Object.keys(PLATFORMS).filter((pl) => cur.byPlatform[pl].accounts).map((pl) => {
      const c = cur.byPlatform[pl], p = prev.byPlatform[pl];
      return `<div class="card"><div class="row between"><h3>${platBadge(pl)}</h3><span class="small muted">${c.accounts} cuenta(s)</span></div>
        <div class="kv" style="margin-top:12px">
          <div><span>Al inicio ${info('followers_start')}</span><b>${fmtN(c.start)}</b></div><div><span>Al final ${info('followers_end')}</span><b>${fmtN(c.end)}</b></div>
          <div><span>Ganados ${info('gained')}</span><b>${fmtN(c.gained)}</b></div><div><span>Perdidos ${info('lost')}</span><b>${fmtN(c.lost)}</b></div>
          <div><span>Crecimiento neto ${info('net')}</span><b>${fmtN(c.net, true)}</b></div><div><span>Crecimiento % ${info('growth_pct')}</span><b>${isNum(c.pct) ? fmtPct(c.pct) : '<span class="na">No disponible</span>'}</b></div>
        </div><p class="small muted" style="margin:10px 0 0">${story('net', c.net, p.net)}</p></div>`;
    }).join('');
    return `${pageHead('Histórico de cuentas', 'Cuánto crecen realmente las comunidades digitales, separadas por plataforma. Los seguidores son un valor acumulado en una fecha: no se suman entre meses.', ctx)}
      <div class="banner binfo"><b>Crecimiento observado.</b>&nbsp;Cuentas oficiales de la UTE y sus facultades. No se atribuye a creadores ni a campañas.</div>
      <div class="grid g4">${[
        kpiCard({ key: 'followers_end', cur: cur.total.end, prev: prev.total.end, foot: 'Suma de cuentas oficiales; una persona puede seguir varias.' }),
        kpiCard({ key: 'net', cur: cur.total.net, prev: prev.total.net, story: story('net', cur.total.net, prev.total.net) }),
        kpiCard({ key: 'growth_pct', cur: cur.total.pct, prev: prev.total.pct, kind: 'pct' }),
        kpiCard({ key: 'lost', cur: cur.total.lost, prev: prev.total.lost, inverse: true }),
      ].join('')}</div>
      ${(() => {
        const accs = ctx.state.accounts.filter((a) => (ctx.f.platform === 'all' || a.platform === ctx.f.platform) && (ctx.f.unit === 'all' || a.unit_id === ctx.f.unit));
        const snapsN = new Map(); ctx.state.account_snapshots.forEach((x) => snapsN.set(x.account_id, (snapsN.get(x.account_id) || 0) + 1));
        ctx.local.evoAcc = (ctx.local.evoAcc || []).filter((id) => accs.some((a) => a.id === id));
        if (!ctx.local.evoAcc.length) ctx.local.evoAcc = accs.filter((a) => a.unit_id === 'u_inst' || !a.unit_id).slice(0, 3).map((a) => a.id);
        if (!ctx.local.evoAcc.length) ctx.local.evoAcc = accs.slice(0, 3).map((a) => a.id);
        ctx.local.evoMetric ??= 'followers'; ctx.local.evoRange ??= 'all'; ctx.local.evoBase ??= false;
        return section('Evolución de las cuentas', 'Curvas mes a mes con todo el histórico guardado. Elija las cuentas y la estadística.', `<div class="card evo">
          <div class="evo-metrics">${Object.entries(EVO).map(([k, [l]]) => `<button class="qchip ${ctx.local.evoMetric === k ? 'on' : ''}" data-evm="${k}">${l}</button>`).join('')}</div>
          <div class="row between" style="margin:10px 0"><div class="seg">${[['12', '12 meses'], ['24', '24 meses'], ['all', 'Todo']].map(([k, l]) => `<button data-evr="${k}" class="${ctx.local.evoRange === k ? 'on' : ''}">${l}</button>`).join('')}</div>
            ${['followers', 'account_reach', 'profile_visits', 'post_reach'].includes(ctx.local.evoMetric) ? `<label class="small"><input type="checkbox" id="evoBase" ${ctx.local.evoBase ? 'checked' : ''}> Base 100 (comparar cuentas de distinto tamaño)</label>` : ''}</div>
          <div class="chart lg"><canvas id="evoChart"></canvas></div>
          <div class="evo-accs">${accs.map((a) => `<button class="acc-t ${ctx.local.evoAcc.includes(a.id) ? 'on' : ''}" data-eva="${a.id}">${platBadge(a.platform)} ${esc(a.handle)}${snapsN.get(a.id) ? '' : ' <span class="muted small">(sin seguidores)</span>'}</button>`).join('')}</div>
        </div>`);
      })()}
      ${section('Por plataforma', 'Instagram, Facebook y TikTok por separado.', `<div class="grid g3">${platCards}</div>`)}
      ${section('Evolución histórica', 'Crecimiento neto agrupado por periodo, con todo el histórico disponible.', `<div class="card"><div class="row between" style="margin-bottom:10px">${tabs('bucket', BUCKETS, ctx.local.comBucket)}</div><div class="chart"><canvas id="netChart"></canvas></div></div>
        <div class="card" style="margin-top:14px"><h3>Seguidores al cierre de cada mes, por plataforma</h3><div class="chart"><canvas id="folChart"></canvas></div></div>`)}
      ${section('Comparación entre facultades y unidades', 'Crecimiento porcentual: permite comparar cuentas grandes y pequeñas en igualdad.', `<div class="card"><div class="chart"><canvas id="unitGrowth"></canvas></div></div>`)}
      ${section('Detalle por cuenta', '', table([
        { key: 'a', label: 'Cuenta', html: (r) => `${platBadge(r.account.platform)} ${esc(r.account.handle)}` },
        { key: 'o', label: 'Unidad', get: (r) => unitName(ctx.state, r.account.unit_id) },
        { key: 'start', label: 'Inicio', get: (r) => r.start, kind: 'int' }, { key: 'end', label: 'Final', get: (r) => r.end, kind: 'int' },
        { key: 'gained', label: 'Ganados', get: (r) => r.gained, kind: 'int' }, { key: 'lost', label: 'Perdidos', get: (r) => r.lost, kind: 'int' },
        { key: 'net', label: 'Neto', get: (r) => r.net, kind: 'int' }, { key: 'pct', label: 'Crecimiento %', get: (r) => r.pct, kind: 'pct', bar: true },
        { key: 'gap', label: 'Revisión', html: (r) => (isNum(r.gap) && Math.abs(r.gap) > Math.max(50, (r.start || 0) * 0.01) ? `<span class="badge" title="Final − inicial no coincide con ganados − perdidos">Diferencia ${r.gap > 0 ? '+' : ''}${r.gap}</span>` : '') },
      ], cur.rows, { sort: 'pct' }) + note('Si "Final − Inicial" no coincide con "Ganados − Perdidos", la plataforma recalculó cuentas (bajas de cuentas falsas, por ejemplo). Se marca en la columna Revisión.'))}`;
  },
  after(el, ctx) {
    bindTabs(el, 'bucket', (t) => { ctx.local.comBucket = t; ctx.rerender(); });
    const evo = el.querySelector('#evoChart');
    if (evo) {
      const m = ctx.local.evoMetric; const base = ctx.local.evoBase && ['followers', 'account_reach', 'profile_visits', 'post_reach'].includes(m);
      const { labels, ds } = evoSeries(ctx, ctx.local.evoAcc, m, ctx.local.evoRange, base);
      lineChart(evo, labels, ds, { kind: base ? 'dec' : EVO[m][1] });
      el.querySelectorAll('[data-evm]').forEach((b) => b.addEventListener('click', () => { ctx.local.evoMetric = b.dataset.evm; ctx.rerender(); }));
      el.querySelectorAll('[data-evr]').forEach((b) => b.addEventListener('click', () => { ctx.local.evoRange = b.dataset.evr; ctx.rerender(); }));
      el.querySelector('#evoBase')?.addEventListener('change', (e) => { ctx.local.evoBase = e.target.checked; ctx.rerender(); });
      el.querySelectorAll('[data-eva]').forEach((b) => b.addEventListener('click', () => {
        const id = b.dataset.eva, cur = ctx.local.evoAcc;
        if (cur.includes(id)) { if (cur.length > 1) ctx.local.evoAcc = cur.filter((x) => x !== id); } else if (cur.length < 8) ctx.local.evoAcc = [...cur, id]; else toast('Máximo 8 cuentas a la vez');
        ctx.rerender();
      }));
    }
    if (!el.querySelector('#netChart')) return;
    const owner = 'institucional';
    const snaps = snapsByAccount(ctx.state);
    const accs = ctx.state.accounts.filter((a) => a.owner_type === owner && (ctx.f.platform === 'all' || a.platform === ctx.f.platform) && (ctx.f.unit === 'all' || a.unit_id === ctx.f.unit));
    // Crecimiento neto por bucket (flujos sí son sumables)
    const buckets = new Map();
    for (const a of accs) for (const s of snaps.get(a.id) || []) {
      if (!isNum(s.gained) || !isNum(s.lost)) continue;
      const b = bucketOf(s.date, ctx.local.comBucket);
      const cur = buckets.get(b) || { gained: 0, lost: 0 }; cur.gained += s.gained; cur.lost += s.lost; buckets.set(b, cur);
    }
    const keys = [...buckets.keys()].sort();
    barChart(el.querySelector('#netChart'), keys.map((k) => (ctx.local.comBucket === 'mes' ? monthLabel(k) : k)), [
      { label: 'Ganados', data: keys.map((k) => buckets.get(k).gained), color: '#0F4495' },
      { label: 'Perdidos', data: keys.map((k) => -buckets.get(k).lost), color: '#E8561E' },
      { label: 'Neto', data: keys.map((k) => buckets.get(k).gained - buckets.get(k).lost), color: '#F0A47D', type: 'line', borderColor: '#D97745', borderWidth: 2, pointRadius: 2 },
    ]);
    // Seguidores por plataforma al cierre de mes
    const months = new Set(); for (const a of accs) for (const s of snaps.get(a.id) || []) months.add(s.date.slice(0, 7));
    const mk = [...months].sort();
    const ds = Object.keys(PLATFORMS).map((pl) => ({ label: PLATFORMS[pl], color: PLAT_COLOR[pl], data: mk.map((m) => {
      let t = null; for (const a of accs.filter((x) => x.platform === pl)) { const s = (snaps.get(a.id) || []).filter((x) => x.date.slice(0, 7) === m).pop(); if (s && isNum(s.followers)) t = (t ?? 0) + s.followers; } return t; }) })).filter((d) => d.data.some((v) => v !== null));
    lineChart(el.querySelector('#folChart'), mk.map(monthLabel), ds);
    if (el.querySelector('#unitGrowth')) {
      const us = unitStats(ctx.state, ctx.f, ctx.p, ctx.enriched).filter((u) => isNum(u.growthPct)).sort((a, b) => b.growthPct - a.growthPct);
      barChart(el.querySelector('#unitGrowth'), us.map((u) => u.unit.name.replace(' (DEMO)', '').replace('Facultad de ', '')), [{ label: 'Crecimiento %', data: us.map((u) => u.growthPct), backgroundColor: us.map((u, i) => SERIES[i % SERIES.length]) }], { kind: 'pct', horizontal: true });
    }
  },
};
const nf = new Intl.NumberFormat('es-EC');
function fmtN(v, signed) { return isNum(v) ? `${signed && v > 0 ? '+' : ''}${nf.format(v)}` : '<span class="na">No disponible</span>'; }
function fmtPct(v) { return `${v > 0 ? '+' : ''}${new Intl.NumberFormat('es-EC', { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(v)} %`; }
