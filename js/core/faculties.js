// Impacto por facultad: suma TODAS las redes de cada unidad (o solo la red elegida). Funciones puras, sin DOM.
import { isNum, median, accountGrowth, snapshotAtOrBefore, inRange, aggregateErReach, groupBy } from './metrics.js';

export const MAX_UNITS = 4;
/** Menos de 3 publicaciones en cualquiera de los dos periodos: la variación no es confiable y no se muestra. */
export const MIN_CMP = 3;

const sum = (xs, f) => { const v = xs.map(f).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const netOf = (g) => (isNum(g.start) && isNum(g.end) ? g.end - g.start : g.net);

/** Agrega o quita una unidad de la selección. Con el máximo alcanzado, no agrega. */
export function toggleUnit(sel, id, max = MAX_UNITS) {
  if (sel.includes(id)) return sel.filter((x) => x !== id);
  return sel.length >= max ? sel : [...sel, id];
}

/** Color estable: cada unidad conserva su puesto aunque se quiten otras. Devuelve { id: 0..max-1 }. */
export function assignSlots(prev, sel) {
  const out = {}; for (const id of sel) if (isNum(prev?.[id])) out[id] = prev[id];
  for (const id of sel) if (!isNum(out[id])) { const used = new Set(Object.values(out)); let i = 0; while (used.has(i)) i++; out[id] = i; }
  return out;
}

/** Métricas de contenido de un conjunto de publicaciones. Sin dato = null, nunca cero. */
export function contentStats(xs) {
  const reach = xs.map((x) => x.m.reach).filter(isNum);
  return { n: xs.length, reach: sum(xs, (x) => x.m.reach), reachN: reach.length, reachMed: median(reach),
    views: sum(xs, (x) => x.m.views), inter: sum(xs, (x) => x.interactions), er: aggregateErReach(xs.map((x) => x.m)).value };
}

function followerStats(accs, snaps, p) {
  const g = accs.map((a) => accountGrowth(snaps.get(a.id) || [], p));
  const both = g.filter((r) => isNum(r.start) && isNum(r.end)); const st = sum(both, (r) => r.start);
  return { fol: sum(g, (r) => r.end), net: sum(g, netOf), growth: isNum(st) && st > 0 ? ((sum(both, (r) => r.end) - st) / st) * 100 : null };
}

/**
 * Una fila por unidad: total del periodo, periodo anterior, desglose por red y serie mensual.
 * accs: cuentas ya filtradas por red/creador. months: [{ from, to }].
 */
export function facultyImpact({ units, accs, snapshots, enriched, p, prev, months = [] }) {
  const snaps = groupBy(snapshots, (s) => s.account_id);
  const byAcc = groupBy(enriched, (x) => x.account_id);
  return units.map((unit) => {
    const mine = accs.filter((a) => a.unit_id === unit.id);
    const posts = mine.flatMap((a) => byAcc.get(a.id) || []);
    const sel = (q, xs = posts) => xs.filter((x) => inRange(x.published_at, q));
    const cur = sel(p);
    const byPlat = {};
    for (const pk of new Set(mine.map((a) => a.platform))) {
      const as = mine.filter((a) => a.platform === pk);
      byPlat[pk] = { ...contentStats(cur.filter((x) => as.some((a) => a.id === x.account_id))), ...followerStats(as, snaps, p) };
    }
    const series = months.map((mo) => {
      let fol = null; for (const a of mine) { const s = snapshotAtOrBefore(snaps.get(a.id) || [], mo.to); if (s && s.date >= mo.from) fol = (fol ?? 0) + s.followers; }
      return { ...contentStats(sel(mo)), fol };
    });
    return { unit, accounts: mine.length, posts: cur, ...contentStats(cur), ...followerStats(mine, snaps, p), prev: contentStats(sel(prev)), byPlat, series };
  });
}

/** Variación % de una métrica de contenido, solo con muestra suficiente en ambos periodos. */
export function changeOf(row, key) {
  const a = row[key], b = row.prev?.[key];
  if (key !== 'n' && (row.n < MIN_CMP || row.prev.n < MIN_CMP)) return null;
  return isNum(a) && isNum(b) && b !== 0 ? ((a - b) / Math.abs(b)) * 100 : null;
}

/** Unidad con el valor más alto; null si hay empate o menos de dos con dato. */
export function leaderOf(rows, key) {
  const v = rows.filter((r) => isNum(r[key])).sort((a, b) => b[key] - a[key]);
  return v.length > 1 && v[0][key] !== v[1][key] ? v[0].unit.id : null;
}
