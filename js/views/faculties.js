// Dashboard: selector de facultades (hasta 4) y comparación de impacto sumando todas sus redes.
import { esc, fmt, fmtCompact, isNum, platBadge, PLAT_COLOR } from '../ui/components.js';
import { lineChart, barChart } from '../ui/charts.js';
import { PLATFORMS } from '../core/analytics.js';
import { MAX_UNITS, MIN_CMP, toggleUnit, assignSlots, facultyImpact, changeOf, leaderOf } from '../core/faculties.js';
import { openDrill } from './drill.js';
import { store } from '../core/store.js';

// Paleta validada para daltonismo (4 puestos, todos los pares). El color sigue a la facultad, no a su posición.
export const UNIT_COLORS = ['#1C4FC4', '#D97745', '#0E9C8A', '#B02E6E'];
const ORDER = { institucional: 0, facultad: 1, posgrado: 2, educacion_continua: 3, otra: 4 };
const METRICS = [
  { k: 'fol', l: 'Seguidores', kind: 'int' }, { k: 'net', l: 'Crecimiento neto', kind: 'int', sign: true },
  { k: 'reach', l: 'Alcance', kind: 'int', drill: 'Alcance' }, { k: 'reachMed', l: 'Alcance típico por publicación', kind: 'int' },
  { k: 'views', l: 'Reproducciones', kind: 'int', drill: 'Reproducciones' }, { k: 'inter', l: 'Interacciones', kind: 'int', drill: 'Interacciones' },
  { k: 'er', l: 'Engagement', kind: 'pct2', drill: 'Engagement' }, { k: 'n', l: 'Publicaciones', kind: 'int', drill: 'Publicaciones' },
];
const CHART_KEYS = ['reach', 'inter', 'er', 'views', 'fol', 'n'];
const mOf = (k) => METRICS.find((m) => m.k === k);

export const unitName = (u) => (u.type === 'institucional' ? 'UTE oficial' : u.name.replace(' (DEMO)', '').replace(/^(Facultad|Fac\.)\s+(de\s+)?(Ciencias\s+de\s+la\s+)?/i, ''));
const val = (v, m) => (isNum(v) ? `${m.sign && v > 0 ? '+' : ''}${fmt(v, m.kind)}` : '<span class="na">No disponible</span>');

/** Unidades que se pueden elegir. El creador solo ve las que tienen cuentas suyas. */
export function pickableUnits(ctx, accs) {
  const has = new Set(accs.map((a) => a.unit_id)), staff = store.user.role !== 'creador';
  return ctx.state.units.filter((u) => has.has(u.id) || (staff && u.active !== false && u.type === 'facultad'))
    .map((u) => ({ ...u, hasData: has.has(u.id) }))
    .sort((a, b) => (ORDER[a.type] ?? 9) - (ORDER[b.type] ?? 9) || unitName(a).localeCompare(unitName(b)));
}

export function facultyPicker(ctx, units) {
  const L = ctx.local, n = L.dUnits.length, full = n >= MAX_UNITS;
  L.dSlots = assignSlots(L.dSlots, L.dUnits);
  return `<div class="fpick" role="group" aria-labelledby="fpickL"><div class="fpick-h"><b id="fpickL">Facultades</b><span class="small muted" aria-live="polite">${n ? `${n} de ${MAX_UNITS} elegidas${full ? ' · quite una para cambiarla' : ''}` : `Elija hasta ${MAX_UNITS} para comparar`}</span></div>
    <div class="chips"><button class="chip fchipu ${n ? '' : 'on'}" data-du="" aria-pressed="${!n}">Toda la UTE</button>${units.map((u) => { const on = L.dUnits.includes(u.id); const off = !u.hasData || (full && !on);
    return `<button class="chip fchipu ${on ? 'on' : ''}" data-du="${esc(u.id)}" aria-pressed="${on}" ${off ? 'disabled' : ''} title="${esc(!u.hasData ? 'Todavía no tiene datos cargados' : off ? `Máximo ${MAX_UNITS} facultades` : u.name)}" ${on ? `style="--uc:${UNIT_COLORS[L.dSlots[u.id]]}"` : ''}>${on ? '<i></i>' : ''}${esc(unitName(u))}${on ? ' ✕' : ''}</button>`; }).join('')}</div></div>`;
}

const rowsFor = (ctx, D) => {
  const L = ctx.local, sel = L.dUnits.length ? L.dUnits.map((id) => ctx.state.units.find((u) => u.id === id)).filter(Boolean) : ctx.state.units.filter((u) => D.accs.some((a) => a.unit_id === u.id));
  return facultyImpact({ units: sel, accs: D.accs, snapshots: ctx.state.account_snapshots, enriched: ctx.enriched, p: ctx.p, prev: ctx.prev, months: L.dUnits.length ? D.ms : [] });
};
const chg = (r, m) => {
  if (m.k === 'fol') return '';
  if (m.k === 'net') return isNum(r.growth) ? `<small class="${r.growth >= 0 ? 'up' : 'down'}">${fmt(r.growth, 'pct')} de crecimiento</small>` : '';
  const d = changeOf(r, m.k); if (few(r, m) && r.n) return '<small class="muted">muestra pequeña</small>'; return d === 0 ? '<small class="muted">igual que antes</small>' : isNum(d) ? `<small class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d), 'int')} %</small>` : '<small class="muted">sin comparación</small>';
};
// Promedios con menos de 3 publicaciones: se muestran, pero avisados y sin marca de "Más alto".
const RATE = new Set(['reachMed', 'er']), few = (r, m) => RATE.has(m.k) && r.n < MIN_CMP;
const partial = (r, m) => (['reach', 'reachMed', 'er'].includes(m.k) && r.reachN < r.n ? `<small class="muted">dato en ${r.reachN} de ${r.n} publ.</small>` : '');
const cellVal = (r, m) => (m.drill && isNum(r[m.k]) && r.n ? `<button class="fcv" data-fdr="${esc(r.unit.id)}" data-fdm="${esc(m.drill)}" title="Ver qué publicaciones forman esta cifra">${val(r[m.k], m)}</button>` : `<b class="fcv">${val(r[m.k], m)}</b>`);

function compareTable(rows, color) {
  return `<div class="card dcard"><h3>Frente a frente</h3><div class="table-wrap"><table class="fcmp" style="--fc:${rows.length}"><thead><tr><th></th>${rows.map((r) => `<th scope="col"><i class="dot" style="background:${color(r)}"></i>${esc(unitName(r.unit))}</th>`).join('')}</tr></thead><tbody>
    ${METRICS.map((m) => { const top = leaderOf(rows.filter((r) => !few(r, m)), m.k), mx = Math.max(...rows.map((r) => (isNum(r[m.k]) ? r[m.k] : 0)));
    return `<tr><th scope="row">${m.l}</th>${rows.map((r) => `<td>${cellVal(r, m)}${top === r.unit.id ? '<span class="ftop">Más alto</span>' : ''}<div class="fbarc"><i style="width:${mx > 0 && isNum(r[m.k]) ? Math.max(0, (r[m.k] / mx) * 100) : 0}%;background:${color(r)}"></i></div>${chg(r, m)}${partial(r, m)}</td>`).join('')}</tr>`; }).join('')}
  </tbody></table></div></div>`;
}
function rankTable(rows, key) {
  const cols = METRICS.filter((m) => m.k !== 'views');
  return `<div class="card dcard"><h3>Todas las facultades y sedes</h3><div class="table-wrap"><table class="dtable frank"><thead><tr><th>Facultad o sede</th>${cols.map((m) => `<th class="r">${m.l}</th>`).join('')}</tr></thead><tbody>
    ${[...rows].sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1)).map((r) => `<tr><td><button class="flink" data-du="${esc(r.unit.id)}">${esc(unitName(r.unit))}</button></td>${cols.map((m) => `<td class="r">${isNum(r[m.k]) ? val(r[m.k], m) : '—'}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div></div>`;
}
function platTable(rows, m) {
  const plats = Object.keys(PLATFORMS).filter((pk) => rows.some((r) => r.byPlat[pk]));
  return `<div class="table-wrap"><table class="dtable fplat"><thead><tr><th>${m.l} por red</th>${plats.map((pk) => `<th class="r">${platBadge(pk)}</th>`).join('')}<th class="r">${plats.length > 1 ? 'Todas' : 'Total'}</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><b>${esc(unitName(r.unit))}</b></td>${plats.map((pk) => `<td class="r">${!r.byPlat[pk] ? '<span class="muted small">sin cuenta</span>' : isNum(r.byPlat[pk][m.k]) ? val(r.byPlat[pk][m.k], m) : `<span class="muted small">${!r.byPlat[pk].n && !['fol', 'net'].includes(m.k) ? 'sin publicaciones' : 'No disponible'}</span>`}</td>`).join('')}<td class="r"><b>${isNum(r[m.k]) ? val(r[m.k], m) : '—'}</b></td></tr>`).join('')}
  </tbody></table></div>`;
}

export function facultySection(ctx, D) {
  const L = ctx.local; L.dMet ??= 'reach'; const m = mOf(L.dMet), rows = rowsFor(ctx, D);
  if (!rows.length) return '';
  const color = (r) => UNIT_COLORS[L.dSlots[r.unit.id]] || UNIT_COLORS[0], n = L.dUnits.length;
  const h = Math.max(200, rows.length * 44 + 70);
  return `<section class="dsec fsec" id="dFac"><h2>${n > 1 ? 'Comparación de facultades' : n ? esc(unitName(rows[0].unit)) : 'Impacto por facultad'} <span class="small muted">· ${L.dPlat === 'all' ? 'todas las redes sumadas' : `solo ${esc(PLATFORMS[L.dPlat])}`}</span></h2>
    ${n > 1 ? compareTable(rows, color) : n ? '' : rankTable(rows, L.dMet)}
    <div class="card dcard"><div class="fred"><h3>¿De qué red viene?</h3><div class="seg" role="group" aria-label="Métrica">${CHART_KEYS.map((k) => `<button data-dmet="${k}" class="${L.dMet === k ? 'on' : ''}" aria-pressed="${L.dMet === k}">${mOf(k).l}</button>`).join('')}</div></div>
      ${rows.some((r) => isNum(r[m.k])) ? `<div class="chart" style="height:${h}px"><canvas id="dFacPlat"></canvas></div>` : `<p class="muted keep">No hay datos de ${m.l.toLowerCase()} en este periodo para esta selección. Pruebe con un periodo más largo.</p>`}${platTable(rows, m)}</div>
    ${n ? `<div class="card dcard"><h3>${m.l} · 12 meses</h3><div class="chart"><canvas id="dFacEvo"></canvas></div></div>` : ''}
    <p class="small muted keep">El alcance suma el de cada publicación en cada red: no son personas únicas. Para comparar facultades de distinto tamaño, mire el engagement y el alcance típico por publicación (mediana). La variación es contra el periodo anterior y pide al menos 3 publicaciones en ambos.</p></section>`;
}

const saveSel = (L) => store.setMeta('dash_sel', { units: L.dUnits, plat: L.dPlat });
/** Recupera la última selección guardada en este navegador (no toca la base de datos). */
export async function loadDashSel(local) { const v = await store.getMeta('dash_sel'); if (v) { if (Array.isArray(v.units)) local.dUnits = v.units.slice(0, MAX_UNITS); if (v.plat === 'all' || PLATFORMS[v.plat]) local.dPlat = v.plat; } }

export function bindFaculties(el, ctx, D, period) {
  const L = ctx.local;
  const redraw = (focus) => { L.dAcc = null; saveSel(L); ctx.rerender(); document.querySelector(focus)?.focus({ preventScroll: true }); };
  el.querySelectorAll('[data-du]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.du; L.dUnits = id ? toggleUnit(L.dUnits, id) : []; redraw(`.fpick [data-du="${CSS.escape(id)}"]`); }));
  el.querySelector('#dPlat')?.addEventListener('change', (e) => { L.dPlat = e.target.value; redraw('#dPlat'); });
  el.querySelectorAll('[data-dmet]').forEach((b) => b.addEventListener('click', () => { L.dMet = b.dataset.dmet; ctx.rerender(); document.querySelector(`[data-dmet="${b.dataset.dmet}"]`)?.focus({ preventScroll: true }); }));
  if (!el.querySelector('#dFac')) return;
  const rows = rowsFor(ctx, D), m = mOf(L.dMet);
  el.querySelectorAll('[data-fdr]').forEach((b) => b.addEventListener('click', () => { const r = rows.find((x) => x.unit.id === b.dataset.fdr); if (r) openDrill(ctx, r.posts, b.dataset.fdm, { period: `${unitName(r.unit)} · ${period}` }); }));
  const ord = L.dUnits.length ? rows : [...rows].sort((a, b) => (b[m.k] ?? -1) - (a[m.k] ?? -1));
  const plats = Object.keys(PLATFORMS).filter((pk) => rows.some((r) => isNum(r.byPlat[pk]?.[m.k])));
  const short = (s) => (s.length > 30 ? s.slice(0, 28) + '…' : s);
  const cP = el.querySelector('#dFacPlat');
  if (cP) barChart(cP, ord.map((r) => short(unitName(r.unit))), plats.map((pk) => ({ label: PLATFORMS[pk], data: ord.map((r) => r.byPlat[pk]?.[m.k] ?? null), color: PLAT_COLOR[pk], borderColor: '#fff', borderWidth: m.k === 'er' ? 0 : 1, borderRadius: 4, maxBarThickness: 24 })), { kind: m.kind, horizontal: true, stacked: m.k !== 'er' });
  const cE = el.querySelector('#dFacEvo');
  if (cE) lineChart(cE, D.ms.map((x) => x.label), rows.map((r) => ({ label: short(unitName(r.unit)), data: r.series.map((x) => (m.k === 'n' ? x.n : x[m.k])), color: UNIT_COLORS[L.dSlots[r.unit.id]], kind: m.kind, borderWidth: 2, pointRadius: 2 })), { kind: m.kind === 'pct2' ? 'pct' : 'int' });
}
