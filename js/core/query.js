// Consulta rápida: cálculos puros (sin DOM) para responder por mes y por cuenta
// "qué se publicó", "qué funcionó mejor", "cuánto acumuló" y "cómo queda frente a otra". Probado en tests/query.test.mjs
import { isNum, median, sumV, accountGrowth, resolvePeriod, previousPeriod, addDays } from './metrics.js';
import { filterPosts, postStats, snapsByAccount, PLATFORMS } from './analytics.js';

const ALL = { platform: 'all', unit: 'all', creator: 'all', format: 'all', funnel: 'all' };
export const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const monthTitle = (ym) => { const t = monthName(ym); return t[0].toUpperCase() + t.slice(1); };
export const monthName = (ym) => `${MONTH_NAMES[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

/** Publicaciones por mes: Map('2026-12' → 208), del más reciente al más antiguo. */
export function monthCounts(posts) {
  const c = {};
  for (const x of posts) { const k = x.published_at.slice(0, 7); c[k] = (c[k] || 0) + 1; }
  return new Map(Object.entries(c).sort(([a], [b]) => (a < b ? 1 : -1)));
}

/** Periodo de un mes calendario; si es el mes de los últimos datos, termina en el último dato. */
export const monthPeriod = (ym, ref) => resolvePeriod(`mes:${ym}`, ref);

/** Cuentas de un alcance: 'all' | 'p:<red>' | 'u:<unidad>' | 'a:<cuenta>'. Solo cuentas con algún dato cargado. */
export function accountsWithData(state) {
  const has = new Set([...state.posts.map((x) => x.account_id), ...state.account_snapshots.map((x) => x.account_id)]);
  return state.accounts.filter((a) => has.has(a.id));
}
export function scopeAccounts(accs, scope) {
  const id = scope.slice(2);
  if (scope.startsWith('p:')) return accs.filter((a) => a.platform === id);
  if (scope.startsWith('u:')) return accs.filter((a) => a.unit_id === id);
  if (scope.startsWith('a:')) return accs.filter((a) => a.id === id);
  return accs;
}
export function scopeName(state, scope) {
  const id = scope.slice(2);
  if (scope.startsWith('p:')) return `Todo ${PLATFORMS[id] || id}`;
  if (scope.startsWith('u:')) return (state.units.find((u) => u.id === id)?.name || 'Unidad').replace(' (DEMO)', '');
  if (scope.startsWith('a:')) { const a = state.accounts.find((x) => x.id === id); return a ? `${a.handle} (${PLATFORMS[a.platform] || a.platform})` : 'Cuenta'; }
  return 'Toda la UTE';
}

// Métricas para ordenar publicaciones y cuentas. "idx" se resume con la mediana (no se suma).
export const Q_METRICS = {
  reach: { label: 'Alcance', get: (x) => x.m.reach }, interactions: { label: 'Interacciones', get: (x) => x.interactions },
  views: { label: 'Reproducciones', get: (x) => x.m.views }, saves: { label: 'Guardados', get: (x) => x.m.saves },
  shares: { label: 'Compartidos', get: (x) => x.m.shares }, comments: { label: 'Comentarios', get: (x) => x.m.comments }, likes: { label: 'Me gusta', get: (x) => x.m.likes },
  idx: { label: 'Vs su promedio', get: (x) => x.idx },
};

/** Mejor primero; las que no tienen el dato quedan al final (nunca cuentan como cero). */
export function rankPosts(posts, key) {
  const get = Q_METRICS[key].get;
  return [...posts].sort((a, b) => { const x = get(a), y = get(b); if (!isNum(x) || !isNum(y)) return isNum(y) - isNum(x); return y - x; });
}

/** Seguidores de un grupo de cuentas en el periodo. since = desde cuándo hay historial, si no cubre el periodo completo. */
function followers(snaps, accs, p) {
  const rows = accs.map((a) => {
    const sn = snaps.get(a.id) || []; const g = accountGrowth(sn, p);
    const viaPhotos = isNum(g.start) && isNum(g.end);
    const first = sn.filter((z) => z.date >= p.from && z.date <= p.to && (isNum(z.gained) || isNum(z.followers))).map((z) => z.date).sort()[0];
    return { end: g.end, net: viaPhotos ? g.end - g.start : g.net, since: !viaPhotos && isNum(g.net) && first > addDays(p.from, 1) ? first : null };
  });
  return { end: sumV(rows.map((r) => r.end)), net: sumV(rows.map((r) => r.net)), nNet: rows.filter((r) => isNum(r.net)).length, since: rows.map((r) => r.since).filter(Boolean).sort().at(-1) || null };
}

/** Todo lo acumulado por un alcance en un periodo. */
export function summarize(state, enriched, accs, p) {
  const ids = new Set(accs.map((a) => a.id));
  const posts = filterPosts(enriched, ALL, p).filter((x) => ids.has(x.account_id));
  return { accs, posts, p, ...postStats(posts), fol: followers(snapsByAccount(state), accs, p) };
}

/** Ranking de cuentas del periodo por una métrica (total; "vs su promedio" = mediana con 3 o más publicaciones). */
export function rankAccounts(state, enriched, accs, p, key) {
  const get = Q_METRICS[key].get; const snaps = snapsByAccount(state);
  const posts = filterPosts(enriched, ALL, p);
  return accs.map((a) => {
    const xs = posts.filter((x) => x.account_id === a.id); const v = xs.map(get).filter(isNum); const st = postStats(xs);
    return { a, n: xs.length, v: key === 'idx' ? (v.length >= 3 ? median(v) : null) : sumV(v), reach: st.reach, reach_med: st.reach_med, interactions: st.interactions, er: st.er, net: followers(snaps, [a], p).net };
  }).filter((r) => r.n > 0).sort((x, y) => (isNum(x.v) && isNum(y.v) ? y.v - x.v : isNum(y.v) - isNum(x.v)));
}

export { previousPeriod };
