// =====================================================================
// Inteligencia de Marketing: conclusiones basadas en reglas explícitas.
// No hay IA generativa: cada frase sale de un cálculo verificable y
// solo se emite si la muestra y la diferencia superan los umbrales.
// =====================================================================
import { CONFIG } from '../config.js';
import { isNum, median, lift, fmt, fmtSigned, fmtCompact, delta, fmtDate } from './metrics.js';
import { groupStats, postStats, FORMATS, FORMATS_PL, FORMATS_ART, PLATFORMS, unitStats, creatorStats, filterPosts, communityStats, audienceData, previousPeriod } from './analytics.js';

const R = () => CONFIG.insights;

function bestGroup(groups, metricKey, { minN = R().minGroupN, higher = true } = {}) {
  const valid = groups.filter((g) => g.n >= minN && isNum(g[metricKey]));
  if (valid.length < 2) return null;
  valid.sort((a, b) => (higher ? b[metricKey] - a[metricKey] : a[metricKey] - b[metricKey]));
  return { best: valid[0], rest: valid.slice(1), all: valid };
}

export function generateInsights(state, f, p, enriched, labels) {
  const out = [];
  const posts = filterPosts(enriched, f, p);
  const periodTxt = `${fmtDate(p.from)} – ${fmtDate(p.to)}`;
  const base = postStats(posts);
  const enough = posts.length >= R().minTotalN;
  if (!enough) {
    out.push({ type: 'aviso', title: 'Muestra insuficiente', text: `Hay ${posts.length} publicaciones en el periodo. Se necesitan al menos ${R().minTotalN} para emitir conclusiones comparativas. Amplíe el periodo o quite filtros.`, evidence: periodTxt });
  }

  // ---- Formatos y temáticas ----
  // Para no confundir plataforma con formato o temática, cada publicación se compara con la
  // mediana de SU plataforma en el periodo (índice relativo: 1,0 = publicación típica).
  if (enough) {
    const rel = (get) => {
      const medByPlat = {};
      for (const pl of Object.keys(PLATFORMS)) medByPlat[pl] = median(posts.filter((x) => x.platform === pl).map(get));
      return (x) => (isNum(get(x)) && isNum(medByPlat[x.platform]) && medByPlat[x.platform] > 0 ? get(x) / medByPlat[x.platform] : null);
    };
    const relReach = rel((x) => x.m.reach), relEr = rel((x) => x.er), relShares = rel((x) => x.m.shares), relComments = rel((x) => x.m.comments), relSaves = rel((x) => x.m.saves);
    const groupRel = (keyFn, relFn) => {
      const g = new Map();
      for (const x of posts) { const k = keyFn(x); const v = relFn(x); if (k == null || !isNum(v)) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(v); }
      return [...g.entries()].map(([key, vals]) => ({ key, n: vals.length, idx: median(vals) })).filter((x) => x.n >= R().minGroupN).sort((a, b) => b.idx - a.idx);
    };
    const say = (idx) => fmt((idx - 1) * 100, 'pct');
    // Formato: solo dentro de una misma plataforma con al menos dos formatos comparables
    for (const pl of Object.keys(PLATFORMS)) {
      const pp = posts.filter((x) => x.platform === pl);
      const fr = groupRel((x) => (x.platform === pl ? x.format : null), relReach);
      if (fr.length >= 2 && (fr[0].idx / fr[1].idx - 1) * 100 >= R().minLiftPct) out.push({ type: 'hallazgo', area: 'contenido', title: `Formato con más alcance en ${PLATFORMS[pl]}`,
        text: `En ${PLATFORMS[pl]}, ${FORMATS_ART[fr[0].key]} alcanzan ${fmt((fr[0].idx / fr[1].idx - 1) * 100, 'pct')} más que ${FORMATS_ART[fr[1].key]} (comparando la publicación típica de cada formato).`,
        evidence: `${fr[0].n} ${FORMATS_PL[fr[0].key]} vs ${fr[1].n} ${FORMATS_PL[fr[1].key]} · ${pp.length} publicaciones en ${PLATFORMS[pl]} · ${periodTxt}`,
        rec: `Priorizar ${FORMATS_PL[fr[0].key]} en ${PLATFORMS[pl]} cuando el objetivo sea visibilidad, y verificar el próximo mes si la diferencia se mantiene.` });
      const fe = groupRel((x) => (x.platform === pl ? x.format : null), relEr);
      if (fe.length >= 2 && (fe[0].idx / fe[fe.length - 1].idx - 1) * 100 >= R().minLiftPct) out.push({ type: 'hallazgo', area: 'contenido', title: `Formato con más interacción en ${PLATFORMS[pl]}`,
        text: `En ${PLATFORMS[pl]}, ${FORMATS_ART[fe[0].key]} logran el engagement por alcance más alto; superan en ${fmt((fe[0].idx / fe[fe.length - 1].idx - 1) * 100, 'pct')} a ${FORMATS_ART[fe[fe.length - 1].key]}.`,
        evidence: `${fe[0].n} y ${fe[fe.length - 1].n} publicaciones · mediana del engagement por alcance · ${periodTxt}` });
    }
    const topicFinding = (relFn, title, verb, minLift, rec) => {
      const t = groupRel((x) => x.topic || null, relFn);
      if (t.length >= 2 && (t[0].idx - 1) * 100 >= minLift) out.push({ type: 'hallazgo', area: 'contenido', title,
        text: `Los contenidos de "${t[0].key}" ${verb} ${say(t[0].idx)} más que la publicación típica de su misma plataforma.`,
        evidence: `${t[0].n} publicaciones de la temática de ${posts.length} · mediana relativa por plataforma · ${periodTxt}`, rec: rec ? rec(t[0].key) : null });
    };
    topicFinding(relEr, 'Temática con mejor engagement', 'obtienen un engagement por alcance', R().minLiftPct,
      (k) => `Probar una mayor frecuencia de contenidos de "${k}" el próximo mes y comparar su engagement con este periodo.`);
    topicFinding(relComments, 'Temática que más conversación genera', 'reciben comentarios', R().minLiftPct * 2);
    topicFinding(relShares, 'Temática más compartida', 'se comparten', R().minLiftPct * 2,
      (k) => `Los compartidos amplían el alcance sin inversión: replicar el enfoque de "${k}" en otras facultades.`);
    topicFinding(relSaves, 'Temática que más se guarda', 'se guardan', R().minLiftPct * 2,
      (k) => `El público guarda "${k}" como referencia: convertirlo en serie o en carrusel de consulta.`);
    topicFinding(relReach, 'Temática con más alcance', 'alcanzan', R().minLiftPct * 2);
    // ---- Sobre / bajo el promedio ----
    const withEr = posts.filter((x) => isNum(x.er));
    if (withEr.length >= R().minTotalN && isNum(base.er)) {
      const above = withEr.filter((x) => x.er > base.er).length;
      out.push({ type: 'dato', area: 'contenido', title: 'Publicaciones sobre y bajo el promedio',
        text: `${above} de ${withEr.length} publicaciones superan el engagement promedio del periodo (${fmt(base.er, 'pct')}); ${withEr.length - above} están por debajo.`,
        evidence: periodTxt });
    }
  }

  // ---- Contenido más compartido (dato puntual) ----
  const topShared = posts.filter((x) => isNum(x.m.shares)).sort((a, b) => b.m.shares - a.m.shares)[0];
  if (topShared) out.push({ type: 'dato', area: 'contenido', title: 'Contenido más compartido',
    text: `"${topShared.title}" (${PLATFORMS[topShared.platform]}) fue compartido ${fmt(topShared.m.shares)} veces.`,
    evidence: `Última captura: ${fmtDate(topShared.captured_at)}`, postId: topShared.id });

  // ---- Plataforma con mayor alcance ----
  const byPlat = groupStats(posts, (x) => x.platform).filter((g) => isNum(g.reach));
  if (byPlat.length >= 2) {
    byPlat.sort((a, b) => b.reach - a.reach);
    out.push({ type: 'dato', area: 'plataformas', title: 'Plataforma con mayor alcance',
      text: `${PLATFORMS[byPlat[0].key]} acumuló ${fmtCompact(byPlat[0].reach)} de alcance en ${byPlat[0].n} publicaciones.`,
      evidence: 'Alcance acumulado (suma por publicación). Cada red define el alcance a su manera: comparación orientativa.' });
  }

  // ---- Unidades ----
  const units = unitStats(state, f, p, enriched).filter((u) => isNum(u.growthPct));
  if (units.length >= 2) {
    units.sort((a, b) => b.growthPct - a.growthPct);
    const u = units[0];
    out.push({ type: 'dato', area: 'unidades', title: 'Unidad con mayor crecimiento',
      text: `${u.unit.name} creció ${fmt(u.growthPct, 'pct')} en seguidores (${fmtSigned(u.followers - u.followersStart)} en cuentas institucionales).`,
      evidence: `Crecimiento observado durante el periodo, no atribuido a una causa · ${periodTxt}` });
  }

  // ---- Creadores (eficiencia, no volumen) ----
  const cs = creatorStats(state, f, p, enriched).filter((c) => c.n >= 3 && isNum(c.reach_med));
  if (cs.length >= 2) {
    cs.sort((a, b) => b.reach_med - a.reach_med);
    const top = cs[0], mostPosts = [...cs].sort((a, b) => b.n - a.n)[0];
    out.push({ type: 'dato', area: 'creadores', title: 'Creador con mejor rendimiento por publicación',
      text: `${top.creator.name} logra ${fmtCompact(top.reach_med)} de alcance típico por publicación con ${top.n} publicaciones.` + (mostPosts.creator.id !== top.creator.id ? ` Quien más publicó fue ${mostPosts.creator.name} (${mostPosts.n}).` : ''),
      evidence: `Mediana por publicación, creadores con 3 o más publicaciones · ${periodTxt}` });
  }

  // ---- Comunidad y descensos ----
  const prevP = previousPeriod(p);
  const com = communityStats(state, f, p).total, comPrev = communityStats(state, f, prevP).total;
  if (isNum(com.net)) out.push({ type: 'dato', area: 'comunidad', title: 'Evolución de la comunidad',
    text: `Las cuentas institucionales ${com.net >= 0 ? 'sumaron' : 'perdieron'} ${fmt(Math.abs(com.net))} seguidores netos (${fmt(com.gained)} ganados, ${fmt(com.lost)} perdidos).` + (isNum(comPrev.net) ? ` En el periodo anterior el neto fue ${fmtSigned(comPrev.net)}.` : ''),
    evidence: 'Crecimiento observado durante el periodo. Suma de cuentas: una persona puede seguir varias.' });
  const prevStats = postStats(filterPosts(enriched, f, prevP));
  const drops = [['reach', 'alcance acumulado'], ['views', 'reproducciones'], ['interactions', 'interacciones'], ['er', 'engagement por alcance']]
    .map(([k, l]) => ({ l, k, d: delta(base[k], prevStats[k]) })).filter((x) => isNum(x.d.pct) && x.d.pct <= -10);
  if (drops.length) out.push({ type: 'alerta', area: 'tendencia', title: 'Indicadores que disminuyeron',
    text: drops.map((x) => `${x.l}: ${fmt(x.d.pct, 'pct')}`).join(' · '),
    evidence: `Frente a ${fmtDate(prevP.from)} – ${fmtDate(prevP.to)}. Publicaciones: ${base.n} vs ${prevStats.n}. Las publicaciones más recientes aún acumulan métricas, lo que puede exagerar la caída.` });

  // ---- Audiencia ----
  const aud = audienceData(state, f, 'seguidores');
  let bestCity = null;
  for (const a of Object.values(aud)) for (const r of a.dims.get('ciudad') || []) if (isNum(r.value_pct) && (!bestCity || r.value_pct > bestCity.r.value_pct)) bestCity = { r, a };
  if (bestCity) out.push({ type: 'dato', area: 'audiencia', title: 'Ciudad con mayor concentración de audiencia',
    text: `${bestCity.r.key} concentra el ${fmt(bestCity.r.value_pct, 'pct')} de los seguidores de ${bestCity.a.account.handle} (${PLATFORMS[bestCity.a.account.platform]}).`,
    evidence: `Dato de seguidores, no de personas alcanzadas · ${fmtDate(bestCity.a.date)}` });

  return out;
}
