// =====================================================================
// Analítica: arma los conjuntos filtrados y calcula indicadores por
// módulo. Todas las funciones son puras (reciben el estado).
// =====================================================================
import {
  isNum, sumN, sumV, median, mean, pct, delta, interactionsOf, erReach, aggregateErReach, erFollowers,
  latestByPost, groupBy, accountGrowth, inRange, monthsIn, endOfMonth, previousPeriod, snapshotAtOrBefore,
  snapshotNear, addDays, monthKey, daysBetween,
} from './metrics.js';

export const PLATFORMS = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };
export const FORMATS = { reel: 'Reel', video: 'Video', carrusel: 'Carrusel', imagen: 'Post', tiktok: 'TikTok', historia: 'Historia', otro: 'Otro' };
/** Etapas del embudo asignables a cada publicación. */
export const FUNNEL = { reconocimiento: 'Reconocimiento', consideracion: 'Consideración', conversion: 'Conversión', fidelizacion: 'Fidelización' };
export const FUNNEL_COLOR = { reconocimiento: '#0F4495', consideracion: '#5B8DD6', conversion: '#E8561E', fidelizacion: '#2F7D5B' };
export const FORMATS_PL = { reel: 'reels', video: 'videos', carrusel: 'carruseles', imagen: 'posts', tiktok: 'TikToks', historia: 'historias', otro: 'otros' };
export const FORMATS_ART = { reel: 'los reels', video: 'los videos', carrusel: 'los carruseles', imagen: 'los posts', tiktok: 'los TikToks', historia: 'las historias', otro: 'otros formatos' };
export const VIDEO_FORMATS = new Set(['reel', 'video', 'tiktok']);
/** Código de color y abreviatura por tipo de publicación (calendario, leyendas). */
export const FORMAT_COLOR = { imagen: '#0F4495', carrusel: '#5B8DD6', reel: '#E8561E', video: '#8E5BB5', tiktok: '#292929', historia: '#D6457A', otro: '#9A948A' };
export const FORMAT_SHORT = { imagen: 'P', carrusel: 'C', reel: 'R', video: 'V', tiktok: 'TT', historia: 'H', otro: '·' };
export const UNIT_TYPES = { institucional: 'Institucional UTE', facultad: 'Facultad', posgrado: 'Posgrados', educacion_continua: 'Educación Continua', otra: 'Otra unidad' };

/** Une cada publicación con su última captura de métricas y valores derivados. */
export function enrichPosts(state) {
  const latest = latestByPost(state.post_metrics);
  const accById = new Map(state.accounts.map((a) => [a.id, a]));
  const handled = new Map(); for (const h of [...(state.comment_handling || [])].sort((a, b) => (a.at > b.at ? 1 : -1))) handled.set(h.post_id, h);
  // Estado de comentarios: respondido (la cuenta contestó todo), gestionado (alguien lo marcó y no llegó nada nuevo después) o pendiente.
  const cstats = new Map((state.post_comment_stats || []).map((r) => { const h = handled.get(r.post_id);
    const isHandled = !!h && h.action === 'gestionado' && (!r.last_comment_at || r.last_comment_at <= h.at);
    const status = r.unanswered === null || r.unanswered === undefined ? 'desconocido' : r.unanswered === 0 ? 'respondido' : isHandled ? 'gestionado' : 'pendiente';
    return [r.post_id, { ...r, status, handling: h || null }]; }));
  const out = state.posts.map((p) => {
    const m = latest.get(p.id) || {};
    const it = interactionsOf(m);
    const acc = accById.get(p.account_id);
    // Si la publicación no trae unidad (p. ej. importada), hereda la de su cuenta institucional.
    return { ...p, unit_id: p.unit_id ?? (acc?.owner_type === 'institucional' ? acc.unit_id : null), m, captured_at: m.captured_at || null, interactions: it.value, interactionsPartial: it.partial,
      er: erReach(m), owner_type: acc?.owner_type || null, metricSource: m.source || null, cm: cstats.get(p.id) || null };
  });
  // Impacto ("× lo normal"): alcance ÷ mediana de alcance de la MISMA cuenta (y mismo tipo: historias aparte)
  // en los 180 días ANTERIORES a la publicación. Así una cuenta que crece no infla sus publicaciones nuevas
  // y no se usa información del futuro. Si hay menos de 5 previas, se usa la mediana histórica de la cuenta.
  const base = accountBaselines(out);
  const byKey = new Map();
  for (const x of out) { if (!isNum(x.m.reach)) continue; const k = baseKey(x); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(x); }
  for (const xs of byKey.values()) xs.sort((a, b) => (a.published_at < b.published_at ? -1 : 1));
  for (const x of out) {
    const b = base.get(baseKey(x)); x.perf = null; x.idx = null; x.base = null; x.baseN = null; x.baseWin = null;
    if (!b || b.n < MIN_BASE) continue;
    if (x.format !== 'historia' && x.captured_at && daysBetween(x.published_at, x.captured_at) < 7) { x.perf = 'reciente'; continue; }
    if (!isNum(x.m.reach)) continue;
    const from = addDays(x.published_at, -WINDOW_DAYS);
    const prior = (byKey.get(baseKey(x)) || []).filter((y) => y.published_at >= from && y.published_at < x.published_at).map((y) => y.m.reach);
    if (prior.length >= MIN_BASE) { x.base = median(prior); x.baseN = prior.length; x.baseWin = 'ventana'; }
    else { x.base = b.reach_med; x.baseN = b.n; x.baseWin = 'historica'; }
    if (!x.base) { x.base = null; continue; }
    x.idx = x.m.reach / x.base;
    x.perf = x.idx >= 1.3 ? 'alto' : x.idx <= 0.7 ? 'bajo' : 'medio';
  }
  return out;
}

export const MIN_BASE = 5;
export const WINDOW_DAYS = 180;
/** Las historias se comparan con las historias de la misma cuenta; el resto, con el feed de la cuenta. */
export const baseKey = (x) => x.account_id + (x.format === 'historia' ? ':historia' : '');
const BASE_KEYS = ['reach', 'views', 'likes', 'comments', 'shares', 'saves', 'profile_visits', 'avg_watch_s', 'completion_rate', 'follows', 'total_watch_s'];
/** Medianas por cuenta (todas las publicaciones con métricas). */
export function accountBaselines(enriched) {
  const by = new Map();
  for (const x of enriched) { const k = baseKey(x); if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
  const res = new Map();
  for (const [id, xs] of by) {
    const o = { n: xs.filter((x) => isNum(x.m.reach)).length };
    for (const k of BASE_KEYS) o[k + '_med'] = median(xs.map((x) => x.m[k]).filter(isNum));
    o.er_med = median(xs.map((x) => x.er).filter(isNum));
    o.interactions_med = median(xs.map((x) => x.interactions).filter(isNum));
    res.set(id, o);
  }
  return res;
}

/** Ranking de la publicación dentro de su cuenta (1 = mejor) por alcance. */
export function rankInAccount(enriched, post) {
  const xs = enriched.filter((x) => baseKey(x) === baseKey(post) && isNum(x.m.reach)).sort((a, b) => b.m.reach - a.m.reach);
  const i = xs.findIndex((x) => x.id === post.id);
  return i < 0 ? null : { pos: i + 1, of: xs.length };
}

/** Rendimiento típico por día de la semana × franja horaria (índice vs su cuenta, mediana). */
export const HOUR_BLOCKS = [[0, 9, '00–09'], [9, 12, '09–12'], [12, 15, '12–15'], [15, 18, '15–18'], [18, 21, '18–21'], [21, 24, '21–24']];
export const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
export function weekdayOf(ymdStr) { const [y, m, d] = ymdStr.split('-').map(Number); return (new Date(y, m - 1, d).getDay() + 6) % 7; }
export function scheduleMatrix(posts, minN = 5) {
  const cells = WEEKDAYS.map(() => HOUR_BLOCKS.map(() => []));
  for (const x of posts) {
    if (!x.published_time || !isNum(x.idx)) continue;
    const h = +x.published_time.slice(0, 2); const bi = HOUR_BLOCKS.findIndex(([a, b]) => h >= a && h < b);
    cells[weekdayOf(x.published_at)][bi].push(x.idx);
  }
  return cells.map((row) => row.map((v) => ({ n: v.length, med: v.length >= minN ? median(v) : null })));
}

/** Filtro de publicaciones por plataforma, unidad, creador y periodo. */
export function filterPosts(posts, f, p) {
  return posts.filter((x) => (!p || inRange(x.published_at, p))
    && (f.platform === 'all' || x.platform === f.platform)
    && (f.unit === 'all' || x.unit_id === f.unit)
    && (f.creator === 'all' || (f.creator === 'none' ? !x.creator_id : x.creator_id === f.creator))
    && (!f.format || f.format === 'all' || x.format === f.format)
    && (!f.funnel || f.funnel === 'all' || (f.funnel === 'none' ? !x.funnel_stage : x.funnel_stage === f.funnel)));
}

/** Cuentas a considerar para comunidad. Nunca se mezclan institucionales y de creadores. */
export function filterAccounts(state, f, ownerType = 'institucional') {
  return state.accounts.filter((a) => (f.platform === 'all' || a.platform === f.platform)
    && (ownerType === 'any' || a.owner_type === ownerType)
    && (f.unit === 'all' || a.unit_id === f.unit));
  // Las cuentas son oficiales (UTE y facultades). El creador es un atributo de la publicación, no de la cuenta.
}

export function snapsByAccount(state) { return groupBy(state.account_snapshots, (s) => s.account_id); }

/** Indicadores de un conjunto de publicaciones. Cada valor incluye cobertura. */
export function postStats(posts) {
  const M = (k) => posts.map((x) => x.m[k]);
  const reach = sumN(M('reach')), views = sumN(M('views'));
  const videos = posts.filter((x) => VIDEO_FORMATS.has(x.format));
  const er = aggregateErReach(posts.map((x) => x.m));
  return {
    n: posts.length,
    reach: reach.value, reachCov: reach, reach_avg: reach.n ? reach.value / reach.n : null, reach_med: median(M('reach')),
    impressions: sumV(M('impressions')), impressionsCov: sumN(M('impressions')),
    views: views.value, viewsCov: views, views_avg: sumN(videos.map((x) => x.m.views)).n ? mean(videos.map((x) => x.m.views)) : null,
    views_med: median(videos.map((x) => x.m.views)),
    interactions: sumV(posts.map((x) => x.interactions)), interactions_med: median(posts.map((x) => x.interactions)),
    likes: sumV(M('likes')), comments: sumV(M('comments')), shares: sumV(M('shares')), saves: sumV(M('saves')),
    savesCov: sumN(M('saves')),
    profile_visits: sumV(M('profile_visits')), clicks: sumV(M('clicks')), clicksCov: sumN(M('clicks')),
    leads: sumV(M('leads')), leadsCov: sumN(M('leads')), conversions: sumV(M('conversions')),
    er: er.value, erCov: er, er_med: median(posts.map((x) => x.er)),
    shares_med: median(M('shares')), saves_med: median(M('saves')), clicks_med: median(M('clicks')),
    avg_watch_s: mean(M('avg_watch_s')), completion_rate: mean(M('completion_rate')),
    total_watch_s: sumV(M('total_watch_s')),
    videos: videos.length,
    carruseles: posts.filter((x) => x.format === 'carrusel').length,
    shortvideo: posts.filter((x) => x.format === 'reel' || x.format === 'tiktok').length,
    creators: new Set(posts.map((x) => x.creator_id).filter(Boolean)).size,
    institutional_interactions: sumV(posts.filter((x) => x.owner_type === 'institucional').map((x) => x.interactions)),
  };
}

/** Comunidad: crecimiento por cuenta y totales por plataforma (solo cuentas del mismo tipo). */
export function communityStats(state, f, p, ownerType = 'institucional') {
  const snaps = snapsByAccount(state);
  const accounts = filterAccounts(state, f, ownerType);
  const rows = accounts.map((a) => ({ account: a, ...accountGrowth(snaps.get(a.id) || [], p) }));
  const total = aggregateGrowth(rows);
  const byPlatform = {};
  for (const k of Object.keys(PLATFORMS)) byPlatform[k] = aggregateGrowth(rows.filter((r) => r.account.platform === k));
  return { rows, total, byPlatform };
}
function aggregateGrowth(rows) {
  // Solo se suman cuentas que tienen dato en ambos extremos, para que el % sea coherente.
  const both = rows.filter((r) => isNum(r.start) && isNum(r.end));
  const start = both.length ? sumV(both.map((r) => r.start)) : null;
  const endBoth = both.length ? sumV(both.map((r) => r.end)) : null;
  // El total al cierre usa todas las cuentas con dato al cierre (aunque no tengan dato al inicio).
  const withEnd = rows.filter((r) => isNum(r.end));
  const end = withEnd.length ? sumV(withEnd.map((r) => r.end)) : null;
  const gained = sumV(rows.map((r) => r.gained)), lost = sumV(rows.map((r) => r.lost));
  return { start, end, gained, lost, net: isNum(gained) && isNum(lost) ? gained - lost : null,
    pct: isNum(start) && start > 0 ? ((endBoth - start) / start) * 100 : null,
    accounts: rows.length, accountsWithData: both.length,
    profile_visits: sumV(rows.map((r) => r.profile_visits)), website_clicks: sumV(rows.map((r) => r.website_clicks)) };
}

/** Todos los KPI del resumen ejecutivo para un periodo. */
export function executiveKpis(state, f, p, enriched) {
  const posts = filterPosts(enriched, f, p);
  const ps = postStats(posts);
  // Los seguidores son de las cuentas oficiales: no se atribuyen a un creador.
  const com = f.creator !== 'all' ? NULL_COM : communityStats(state, f, p, 'institucional').total;
  return { ps, com, owner: 'institucional', creatorFiltered: f.creator !== 'all' };
}

const NULL_COM = { start: null, end: null, gained: null, lost: null, net: null, pct: null, accounts: 0, accountsWithData: 0, profile_visits: null, website_clicks: null };
export function compareKpis(state, f, p, enriched) {
  const prev = previousPeriod(p);
  return { cur: executiveKpis(state, f, p, enriched), prev: executiveKpis(state, f, prev, enriched), prevPeriod: prev };
}

/** Serie mensual de un periodo (para gráficos de evolución). */
export function monthlySeries(state, f, p, enriched) {
  const posts = filterPosts(enriched, f, null);
  const byMonth = groupBy(posts, (x) => monthKey(x.published_at));
  const snaps = snapsByAccount(state);
  const accounts = f.creator !== 'all' ? [] : filterAccounts(state, f, 'institucional');
  return monthsIn(p).map((mk) => {
    const [y, m] = mk.split('-').map(Number);
    const mp = { from: `${mk}-01`, to: endOfMonth(y, m - 1) };
    const ps = postStats(byMonth.get(mk) || []);
    const followersByPlat = {};
    let followers = null, gained = null, lost = null;
    for (const a of accounts) {
      const s = snapshotAtOrBefore(snaps.get(a.id) || [], mp.to);
      const g = accountGrowth(snaps.get(a.id) || [], mp);
      if (s && s.date >= mp.from) { followers = (followers ?? 0) + s.followers; followersByPlat[a.platform] = (followersByPlat[a.platform] ?? 0) + s.followers; }
      if (isNum(g.gained)) gained = (gained ?? 0) + g.gained;
      if (isNum(g.lost)) lost = (lost ?? 0) + g.lost;
    }
    return { month: mk, ...ps, followers, followersByPlat, gained, lost, net: isNum(gained) && isNum(lost) ? gained - lost : null };
  });
}

/** Agrupa publicaciones y calcula estadísticas por grupo. */
export function groupStats(posts, keyFn) {
  const g = groupBy(posts, keyFn);
  return [...g.entries()].filter(([k]) => k != null).map(([k, list]) => {
    const idx = list.map((x) => x.idx).filter(isNum);
    return { key: k, ...postStats(list), idx_med: idx.length >= 3 ? median(idx) : null };
  });
}

export const RANKINGS = {
  idx: { label: 'Impacto vs su cuenta', get: (x) => x.idx, kind: 'dec', suffix: '×' },
  shares: { label: 'Compartidos y envíos', get: (x) => x.m.shares },
  saves: { label: 'Guardados', get: (x) => x.m.saves },
  avg_watch_s: { label: 'Segundos vistos (promedio)', get: (x) => x.m.avg_watch_s, kind: 'sec' },
  comments: { label: 'Comentarios', get: (x) => x.m.comments },
  reach: { label: 'Alcance', get: (x) => x.m.reach },
  views: { label: 'Reproducciones', get: (x) => x.m.views },
  interactions: { label: 'Interacciones', get: (x) => x.interactions },
  er: { label: 'Engagement por alcance', get: (x) => x.er, kind: 'pct' },
  clicks: { label: 'Clics', get: (x) => x.m.clicks },
};
export function topN(posts, key, n = 10) {
  const get = RANKINGS[key].get;
  return posts.filter((x) => isNum(get(x))).sort((a, b) => get(b) - get(a)).slice(0, n);
}

/** Cuadrantes alcance vs engagement respecto a la mediana del periodo. */
export function quadrants(posts) {
  const valid = posts.filter((x) => isNum(x.m.reach) && isNum(x.er));
  const mr = median(valid.map((x) => x.m.reach)), me = median(valid.map((x) => x.er));
  const q = { highReachLowEr: [], lowReachHighEr: [], stars: [], low: [] };
  for (const x of valid) {
    const hr = x.m.reach >= mr, he = x.er >= me;
    if (hr && !he) q.highReachLowEr.push(x); else if (!hr && he) q.lowReachHighEr.push(x);
    else if (hr && he) q.stars.push(x); else q.low.push(x);
  }
  return { ...q, medReach: mr, medEr: me, n: valid.length };
}

/** Estadísticas por creador (totales y eficiencia por publicación). */
export function creatorStats(state, f, p, enriched) {
  const posts = filterPosts(enriched, { ...f, creator: 'all' }, p).filter((x) => x.creator_id);
  const prevP = previousPeriod(p);
  const prevPosts = filterPosts(enriched, { ...f, creator: 'all' }, prevP).filter((x) => x.creator_id);
  const prevBy = groupBy(prevPosts, (x) => x.creator_id);
  return state.creators.map((c) => {
    const list = posts.filter((x) => x.creator_id === c.id);
    const prevStats = postStats(prevBy.get(c.id) || []);
    return { creator: c, ...postStats(list), prev: prevStats, platforms: [...new Set(list.map((x) => x.platform))] };
  }).filter((r) => r.n > 0 || f.creator === r.creator.id);
}

/** Unidad vigente de un creador en una fecha según su historial de asignaciones. */
export function creatorUnitAt(state, creatorId, date) {
  const a = state.creator_assignments.filter((x) => x.creator_id === creatorId && x.start_date <= date && (!x.end_date || x.end_date >= date));
  return a.sort((x, y) => (x.start_date < y.start_date ? 1 : -1))[0]?.unit_id || null;
}

/** Comparación de unidades: tamaño, volumen y rendimiento. */
export function unitStats(state, f, p, enriched) {
  const posts = filterPosts(enriched, { ...f, unit: 'all' }, p);
  const snaps = snapsByAccount(state);
  return state.units.filter((u) => u.active !== false).map((u) => {
    const list = posts.filter((x) => x.unit_id === u.id);
    const accs = state.accounts.filter((a) => a.unit_id === u.id && a.owner_type === 'institucional' && (f.platform === 'all' || a.platform === f.platform));
    const g = aggregateGrowth(accs.map((a) => ({ account: a, ...accountGrowth(snaps.get(a.id) || [], p) })));
    const ps = postStats(list);
    return { unit: u, ...ps, followers: g.end, net: g.net, growthPct: g.pct, followersStart: g.start,
      erFollowers: erFollowers(ps.interactions, g.end), accounts: accs.length };
  });
}

/** Antes / después de una campaña. Diferencia correlación de atribución. */
export function campaignBeforeAfter(state, enriched, campaign, windowDays, custom) {
  let before, after;
  if (windowDays === 'custom' && custom) { before = custom.before; after = custom.after; }
  else {
    const d = Number(windowDays);
    before = { from: addDays(campaign.start_date, -d), to: addDays(campaign.start_date, -1) };
    after = { from: campaign.start_date, to: addDays(campaign.start_date, d - 1) };
  }
  const f = { platform: 'all', unit: campaign.unit_id || 'all', creator: 'all' };
  const plats = campaign.platforms?.length ? new Set(campaign.platforms) : null;
  const sel = (p) => filterPosts(enriched, f, p).filter((x) => !plats || plats.has(x.platform));
  const sb = postStats(sel(before)), sa = postStats(sel(after));
  const campaignPosts = enriched.filter((x) => x.campaign_id === campaign.id);
  // Seguidores: requiere registros cerca de las fechas de corte (±3 días)
  const snaps = snapsByAccount(state);
  const accs = state.accounts.filter((a) => a.owner_type === 'institucional' && (!campaign.unit_id || a.unit_id === campaign.unit_id) && (!plats || plats.has(a.platform)));
  const fol = (date) => { let t = null, ok = 0; for (const a of accs) { const s = snapshotNear(snaps.get(a.id) || [], date); if (s) { t = (t ?? 0) + s.followers; ok++; } } return ok === accs.length && ok ? t : null; };
  const folBefore = fol(addDays(before.from, -1)), folStart = fol(addDays(after.from, -1)), folAfter = fol(after.to);
  const metric = (k, a, b) => ({ key: k, ...delta(a, b) });
  const rows = [
    metric('reach', sa.reach, sb.reach), metric('views', sa.views, sb.views), metric('interactions', sa.interactions, sb.interactions),
    metric('er_reach', sa.er, sb.er), metric('profile_visits', sa.profile_visits, sb.profile_visits), metric('clicks', sa.clicks, sb.clicks),
    metric('leads', sa.leads, sb.leads), metric('posts', sa.n, sb.n),
    { key: 'followers_net', ...delta(isNum(folAfter) && isNum(folStart) ? folAfter - folStart : null, isNum(folStart) && isNum(folBefore) ? folStart - folBefore : null) },
  ];
  return { before, after, sb, sa, rows, campaignPosts: postStats(campaignPosts), campaignPostList: campaignPosts,
    attribution: campaignPosts.some((x) => isNum(x.m.leads) || isNum(x.m.follows)) ? 'parcial' : 'sin_atribucion' };
}

/** Audiencias más recientes por cuenta/dimensión, sin mezclar tipos de audiencia. */
export function audienceData(state, f, audienceType = 'seguidores') {
  const accs = filterAccounts(state, f, 'institucional');
  const out = {};
  for (const a of accs) {
    const rows = state.audiences.filter((r) => r.account_id === a.id && r.audience_type === audienceType);
    if (!rows.length) continue;
    const lastDate = rows.reduce((d, r) => (r.date > d ? r.date : d), '');
    const latest = rows.filter((r) => r.date === lastDate);
    out[a.id] = { account: a, date: lastDate, dims: groupBy(latest, (r) => r.dimension) };
  }
  return out;
}

export { previousPeriod, pct, delta, median, mean, sumV, isNum };
