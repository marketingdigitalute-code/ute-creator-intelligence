// =====================================================================
// Motor de cálculos puros (sin DOM). Probado en tests/metrics.test.mjs
// Regla central: null = "No disponible"; 0 = cero real. Nunca se mezclan.
// =====================================================================

export const INTERACTION_KEYS = ['likes', 'comments', 'shares', 'saves'];
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Suma ignorando nulos. Devuelve también la cobertura (n con dato / total). */
export function sumN(values) {
  let s = 0, n = 0, total = 0;
  for (const v of values) { total++; if (isNum(v)) { s += v; n++; } }
  return { value: n ? s : null, n, total };
}
export const sumV = (values) => sumN(values).value;

export function mean(values) {
  const a = values.filter(isNum);
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
}
export function median(values) {
  const a = values.filter(isNum).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export const pct = (a, b) => (isNum(a) && isNum(b) && b !== 0 ? (a / b) * 100 : null);

/** Comparación actual vs anterior. */
export function delta(cur, prev) {
  const abs = isNum(cur) && isNum(prev) ? cur - prev : null;
  const rel = isNum(cur) && isNum(prev) && prev !== 0 ? ((cur - prev) / Math.abs(prev)) * 100 : null;
  return { cur: isNum(cur) ? cur : null, prev: isNum(prev) ? prev : null, abs, pct: rel,
    trend: abs === null ? 'na' : abs > 0 ? 'up' : abs < 0 ? 'down' : 'flat' };
}

/** Interacciones de una publicación = me gusta + comentarios + compartidos + guardados.
 *  Las reproducciones NUNCA se suman. Si falta algún componente se marca como parcial. */
export function interactionsOf(m) {
  if (!m) return { value: null, partial: false, missing: INTERACTION_KEYS };
  const missing = INTERACTION_KEYS.filter((k) => !isNum(m[k]));
  if (missing.length === INTERACTION_KEYS.length) return { value: null, partial: false, missing };
  const value = INTERACTION_KEYS.reduce((s, k) => s + (isNum(m[k]) ? m[k] : 0), 0);
  return { value, partial: missing.length > 0, missing };
}

/** Engagement por alcance de una publicación (%). */
export function erReach(m) {
  const i = interactionsOf(m).value;
  return isNum(m?.reach) && m.reach > 0 ? pct(i, m.reach) : null;
}

/** Engagement por alcance agregado (ponderado): Σinteracciones / Σalcance × 100,
 *  usando SOLO publicaciones que tienen ambos datos (mismo denominador). */
export function aggregateErReach(items) {
  let i = 0, r = 0, n = 0;
  for (const m of items) {
    const it = interactionsOf(m).value;
    if (isNum(it) && isNum(m.reach) && m.reach > 0) { i += it; r += m.reach; n++; }
  }
  return { value: n ? (i / r) * 100 : null, n, total: items.length, interactions: n ? i : null, reach: n ? r : null };
}

/** Engagement por seguidores (%): interacciones / seguidores de referencia × 100. */
export const erFollowers = (interactions, followers) => (isNum(followers) && followers > 0 ? pct(interactions, followers) : null);

/** Crecimiento de comunidad. Fórmulas pedidas por la Dirección. */
export function growth({ start, end, gained, lost }) {
  const net = isNum(gained) && isNum(lost) ? gained - lost : null;
  const netSnap = isNum(start) && isNum(end) ? end - start : null;
  const growthPct = isNum(start) && isNum(end) && start > 0 ? ((end - start) / start) * 100 : null;
  // Diferencia entre (ganados - perdidos) y (final - inicial): señal de datos inconsistentes.
  const gap = isNum(net) && isNum(netSnap) ? netSnap - net : null;
  return { start: isNum(start) ? start : null, end: isNum(end) ? end : null, gained: isNum(gained) ? gained : null,
    lost: isNum(lost) ? lost : null, net, netSnap, pct: growthPct, gap };
}

// ---------------- Fechas (cadenas YYYY-MM-DD, sin zonas horarias) ----------------
export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
export const monthKey = (s) => s.slice(0, 7);
export const endOfMonth = (y, m) => ymd(new Date(y, m + 1, 0)); // m 0-based
export const inRange = (s, p) => s >= p.from && s <= p.to;

export function monthsIn(p) {
  const out = []; let [y, m] = p.from.split('-').map(Number); m -= 1;
  const [ty, tm] = p.to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm - 1)) { out.push(`${y}-${pad(m + 1)}`); m++; if (m > 11) { m = 0; y++; } }
  return out;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const monthLabel = (k) => `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;
export const fmtDate = (s) => (s ? `${Number(s.slice(8, 10))} ${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}` : '—');

/** Resuelve un preset de periodo respecto a una fecha de referencia (último dato disponible). */
export function resolvePeriod(preset, ref, custom) {
  const r = parseYmd(ref); const y = r.getFullYear(), m = r.getMonth();
  const start = (yy, mm) => ymd(new Date(yy, mm, 1));
  // Un mes concreto ("mes:2026-12"). Si es el mes del último dato, termina en ese dato.
  const mo = /^mes:(\d{4})-(\d{2})$/.exec(preset || '');
  if (mo) { const end = endOfMonth(+mo[1], +mo[2] - 1), from = `${mo[1]}-${mo[2]}-01`; return { from, to: ref >= from && ref < end ? ref : end, label: monthLabel(`${mo[1]}-${mo[2]}`) }; }
  switch (preset) {
    case 'mes_actual': return { from: start(y, m), to: ref, label: 'Mes actual' };
    case 'mes_anterior': return { from: start(y, m - 1), to: endOfMonth(y, m - 1), label: 'Mes anterior' };
    case '3m': return { from: start(y, m - 2), to: ref, label: 'Últimos 3 meses' };
    case '6m': return { from: start(y, m - 5), to: ref, label: 'Últimos 6 meses' };
    case '12m': return { from: start(y, m - 11), to: ref, label: 'Últimos 12 meses' };
    case 'anio': return { from: `${y}-01-01`, to: ref, label: `Año ${y}` };
    case 'anio_anterior': return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `Año ${y - 1}` };
    case 'custom': return { from: custom.from, to: custom.to, label: 'Personalizado' };
    default: return resolvePeriod('3m', ref);
  }
}

/** Periodo anterior de igual duración. Si el periodo son meses completos, se usan meses completos. */
export function previousPeriod(p) {
  const f = parseYmd(p.from), t = parseYmd(p.to);
  const fullMonthStart = f.getDate() === 1;
  if (fullMonthStart) {
    const months = (t.getFullYear() - f.getFullYear()) * 12 + t.getMonth() - f.getMonth() + 1;
    const from = ymd(new Date(f.getFullYear(), f.getMonth() - months, 1));
    // mismo número de días transcurridos dentro del último mes si el periodo actual está en curso
    const lastMonthEnd = ymd(new Date(t.getFullYear(), t.getMonth() + 1, 0));
    if (p.to === lastMonthEnd) return { from, to: ymd(new Date(f.getFullYear(), f.getMonth(), 0)), label: 'Periodo anterior' };
    const to = ymd(new Date(t.getFullYear(), t.getMonth() - months, Math.min(t.getDate(), new Date(t.getFullYear(), t.getMonth() - months + 1, 0).getDate())));
    return { from, to, label: 'Periodo anterior' };
  }
  const len = daysBetween(p.from, p.to);
  const to = addDays(p.from, -1);
  return { from: addDays(to, -len), to, label: 'Periodo anterior' };
}
export function yearAgo(p) {
  const shift = (s) => `${Number(s.slice(0, 4)) - 1}${s.slice(4)}`.replace('-02-29', '-02-28');
  return { from: shift(p.from), to: shift(p.to), label: 'Mismo periodo del año anterior' };
}

/** Última captura de métricas por publicación (las métricas son acumuladas desde la publicación). */
export function latestByPost(metrics) {
  const map = new Map();
  for (const m of metrics) {
    const cur = map.get(m.post_id);
    if (!cur || m.captured_at > cur.captured_at) map.set(m.post_id, m);
  }
  return map;
}

export function groupBy(arr, fn) {
  const map = new Map();
  for (const x of arr) { const k = fn(x); if (!map.has(k)) map.set(k, []); map.get(k).push(x); }
  return map;
}

/** Snapshot de seguidores aplicable al inicio de un periodo: el último con fecha < from. */
export function snapshotBefore(snaps, from) {
  let best = null;
  for (const s of snaps) if (s.date < from && isNum(s.followers) && (!best || s.date > best.date)) best = s;
  return best;
}
export function snapshotAtOrBefore(snaps, to) {
  let best = null;
  for (const s of snaps) if (s.date <= to && isNum(s.followers) && (!best || s.date > best.date)) best = s;
  return best;
}
/** Snapshot más cercano a una fecha dentro de ±tol días (para análisis antes/después). */
export function snapshotNear(snaps, date, tol = 3) {
  let best = null, bd = Infinity;
  for (const s of snaps) {
    if (!isNum(s.followers)) continue;
    const d = Math.abs(daysBetween(s.date, date));
    if (d <= tol && d < bd) { best = s; bd = d; }
  }
  return best;
}

/** Crecimiento de una cuenta en un periodo a partir de sus snapshots. */
export function accountGrowth(snaps, p) {
  const s0 = snapshotBefore(snaps, p.from);
  const s1 = snapshotAtOrBefore(snaps, p.to);
  const inP = snaps.filter((s) => inRange(s.date, p));
  return {
    ...growth({ start: s0?.followers ?? null, end: s1 && s1.date >= p.from ? s1.followers : null,
      gained: sumV(inP.map((s) => s.gained)), lost: sumV(inP.map((s) => s.lost)) }),
    startDate: s0?.date ?? null, endDate: s1?.date ?? null,
    profile_visits: sumV(inP.map((s) => s.profile_visits)),
    website_clicks: sumV(inP.map((s) => s.website_clicks)),
  };
}

/** Prueba de diferencia: una conclusión solo se emite si hay muestra y diferencia suficientes. */
export const INSIGHT_RULES = { minGroupN: 5, minTotalN: 15, minLiftPct: 15 };
export function lift(groupVal, baseVal) { return isNum(groupVal) && isNum(baseVal) && baseVal !== 0 ? ((groupVal - baseVal) / baseVal) * 100 : null; }

// ---------------- Formato numérico es-EC ----------------
const nf0 = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('es-EC', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const NA = 'No disponible';
export function fmt(v, kind = 'int') {
  if (!isNum(v)) return NA;
  if (kind === 'pct') return `${nf1.format(v)} %`;
  if (kind === 'pct2') return `${nf2.format(v)} %`;
  if (kind === 'dec') return nf1.format(v);
  if (kind === 'sec') return v >= 60 ? `${Math.floor(v / 60)} min ${Math.round(v % 60)} s` : `${nf1.format(v)} s`;
  if (kind === 'hours') return `${nf0.format(v / 3600)} h`;
  if (kind === 'usd') return `US$ ${nf0.format(v)}`;
  return nf0.format(v);
}
export function fmtCompact(v) {
  if (!isNum(v)) return NA;
  const a = Math.abs(v);
  if (a >= 1e6) return `${nf1.format(v / 1e6)} M`;
  if (a >= 1e4) return `${nf1.format(v / 1e3)} mil`;
  return nf0.format(v);
}
export function fmtSigned(v, kind = 'int') {
  if (!isNum(v)) return NA;
  const s = fmt(Math.abs(v), kind);
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : s;
}
