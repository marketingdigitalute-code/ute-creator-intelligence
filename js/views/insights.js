// Insights: análisis por cuentas (una, varias o todas) o por publicación individual.
// Mejor horario, mejor día, mejor formato, cifras clave del periodo vs el anterior y qué hacer en el siguiente.
// Todo se calcula con datos guardados; con poca muestra se dice. Las relaciones son asociaciones, no causas.
import { esc, fmt, isNum, platBadge, thumb, ICONS, fmtDate } from '../ui/components.js';
import { median, accountGrowth } from '../core/metrics.js';
import { filterPosts, PLATFORMS, FORMATS, FORMAT_COLOR, FUNNEL, FUNNEL_COLOR, HOUR_BLOCKS, WEEKDAYS, weekdayOf, rankInAccount, snapsByAccount } from '../core/analytics.js';
import { pickPost, openPost, bindPostClicks, accountOf, perfPill, impactExplain } from './shared.js';

const MIN = 3; // mínimo de publicaciones por grupo para opinar
const ALL = { platform: 'all', unit: 'all', creator: 'all', format: 'all', funnel: 'all' };
const sum = (xs, f) => { const v = xs.map(f).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const med = (xs, f) => { const v = xs.map(f).filter(isNum); return v.length ? median(v) : null; };
const pctTxt = (a, b) => (isNum(a) && isNum(b) && b ? `${a >= b ? '+' : ''}${fmt(((a - b) / b) * 100, 'dec')} %` : '');
const blockOf = (t) => { const h = Number(String(t).slice(0, 2)); return HOUR_BLOCKS.findIndex(([a, b]) => h >= a && h < b); };
const idxTxt = (v) => (isNum(v) ? `${v >= 1 ? '+' : '−'}${fmt(Math.abs((v - 1) * 100), 'int')} %` : '—');

function groupIdx(posts, keyFn, labels) {
  const g = new Map();
  for (const x of posts) { if (!isNum(x.idx)) continue; const k = keyFn(x); if (k == null || k < 0) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
  return [...g.entries()].map(([k, xs]) => ({ k, label: labels(k), n: xs.length, idx: median(xs.map((x) => x.idx)), shares: med(xs, (x) => x.m.shares), saves: med(xs, (x) => x.m.saves), watch: med(xs, (x) => x.m.avg_watch_s) }))
    .sort((a, b) => b.idx - a.idx);
}
function bars(rows, colorFn) {
  const max = Math.max(...rows.map((r) => r.idx), 1);
  return `<div class="ibars">${rows.map((r) => `<div class="ibar ${r.n < MIN ? 'thin' : ''}"><span class="il">${r.label}</span><span class="it"><i style="width:${Math.round((r.idx / max) * 100)}%;background:${colorFn ? colorFn(r.k) : '#0F4495'}"></i></span><b>${idxTxt(r.idx)}</b><small>${r.n} publ.</small></div>`).join('')}</div>`;
}

function accountsAnalysis(ctx, accIds) {
  const inAcc = (x) => accIds.includes(x.account_id);
  const cur = filterPosts(ctx.enriched, ALL, ctx.p).filter(inAcc), prev = filterPosts(ctx.enriched, ALL, ctx.prev).filter(inAcc);
  // Horario, día y formato: últimos 6 meses hasta el fin del periodo (más muestra).
  const d6 = new Date(ctx.p.to + 'T00:00:00'); d6.setMonth(d6.getMonth() - 6);
  const wide = filterPosts(ctx.enriched, ALL, { from: d6.toISOString().slice(0, 10), to: ctx.p.to }).filter(inAcc).filter((x) => x.perf !== 'reciente');
  if (!cur.length && !wide.length) return '<div class="card muted">No hay publicaciones de esta selección en el periodo ni en los 6 meses previos.</div>';
  const erOf = (xs) => { const ok = xs.filter((x) => isNum(x.interactions) && isNum(x.m.reach) && x.m.reach > 0); const r = sum(ok, (x) => x.m.reach); return r ? (sum(ok, (x) => x.interactions) / r) * 100 : null; };
  const snaps = snapsByAccount(ctx.state);
  const netOf = (p) => sum(accIds, (id) => { const g = accountGrowth(snaps.get(id) || [], p); return isNum(g.start) && isNum(g.end) ? g.end - g.start : null; });
  const k = (xs, p) => ({ n: xs.length, reach: sum(xs, (x) => x.m.reach), er: erOf(xs), net: netOf(p), sharesPer: med(xs, (x) => x.m.shares), savesPer: med(xs, (x) => x.m.saves), watch: med(xs, (x) => x.m.avg_watch_s) });
  const c = k(cur, ctx.p), p = k(prev, ctx.prev);
  const hours = groupIdx(wide.filter((x) => x.published_time), (x) => blockOf(x.published_time), (i) => `${HOUR_BLOCKS[i][2]} h`).sort((a, b) => a.k - b.k);
  const days = groupIdx(wide, (x) => weekdayOf(x.published_at), (i) => WEEKDAYS[i]).sort((a, b) => a.k - b.k);
  const formats = groupIdx(wide, (x) => x.format, (f) => FORMATS[f] || f);
  const ok = (rows) => rows.filter((r) => r.n >= MIN).sort((a, b) => b.idx - a.idx);
  const bh = ok(hours), bd = ok(days), bf = ok(formats);
  const top = [...cur].filter((x) => isNum(x.idx)).sort((a, b) => b.idx - a.idx).slice(0, 3);

  // 1) Qué hacer el próximo periodo: tarjetas con una cifra grande y la evidencia en una línea.
  const next = [];
  if (bf.length >= 2 && bf[0].idx >= bf[bf.length - 1].idx * 1.2) next.push({ icon: '▶', big: bf[0].label, what: 'Formato a priorizar', why: `${idxTxt(bf[0].idx)} de alcance · ${bf[0].n} publ. ${esc(bf[bf.length - 1].label)} rinde ${idxTxt(bf[bf.length - 1].idx)}` });
  if (bh.length >= 2 && bh[0].idx >= 1.1) next.push({ icon: '◷', big: bh[0].label, what: 'Mejor hora para publicar', why: `${idxTxt(bh[0].idx)} de alcance · evite ${bh[bh.length - 1].label}` });
  if (bd.length >= 2 && bd[0].idx >= 1.1) next.push({ icon: '▦', big: bd[0].label, what: 'Mejor día', why: `${idxTxt(bd[0].idx)} de alcance · el más flojo: ${bd[bd.length - 1].label}` });
  const shareFmt = bf.filter((r) => isNum(r.shares)).sort((a, b) => b.shares - a.shares)[0];
  if (shareFmt) next.push({ icon: '↗', big: shareFmt.label, what: 'Para que lo compartan', why: `mediana ${fmt(shareFmt.shares, 'int')} compartidos por publicación` });
  if (p.n && c.n < p.n * 0.8) next.push({ icon: '＋', big: `${p.n} publ.`, what: 'Recupere la frecuencia', why: `este periodo fueron ${c.n} (${Math.round((1 - c.n / p.n) * 100)} % menos)` });

  // 2) Cambios significativos frente al periodo anterior (umbral 20 % y muestra mínima).
  const changes = [];
  const chg = (label, v, pv, kind, enough = true) => { if (!enough || !isNum(v) || !isNum(pv) || !pv) return; const d = ((v - pv) / Math.abs(pv)) * 100; if (Math.abs(d) >= 20) changes.push({ label, v: fmt(v, kind), pv: fmt(pv, kind), d }); };
  chg('Publicaciones', c.n, p.n, 'int');
  chg('Engagement', c.er, p.er, 'pct2', c.n >= 5 && p.n >= 5);
  chg('Seguidores ganados', c.net, p.net, 'int');
  chg('Compartidos por publicación', c.sharesPer, p.sharesPer, 'int', c.n >= 5 && p.n >= 5);
  chg('Guardados por publicación', c.savesPer, p.savesPer, 'int', c.n >= 5 && p.n >= 5);
  chg('Segundos vistos', c.watch, p.watch, 'sec', c.n >= 5 && p.n >= 5);

  const kpi = (l, v, pv, kind = 'int') => { const d = isNum(v) && isNum(pv) && pv ? ((v - pv) / Math.abs(pv)) * 100 : null; return `<div class="ik"><span>${l}</span><b>${isNum(v) ? fmt(v, kind) : '<span class="na">No disponible</span>'}</b><small class="${isNum(d) ? (d >= 0 ? 'up' : 'down') : ''}">${isNum(d) ? `${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d), 'dec')} % vs anterior` : ''}</small></div>`; };
  return `<section class="inext"><h2>Para el próximo periodo</h2>
      ${next.length ? `<div class="incards">${next.slice(0, 4).map((n, i) => `<div class="inc"><span class="inc-n">${i + 1}</span><small>${n.what}</small><b>${esc(n.big)}</b><p>${n.why}</p></div>`).join('')}</div>` : '<div class="card muted">Con esta muestra no hay diferencias claras. Mantenga lo que funciona o amplíe la selección.</div>'}
    </section>
    <div class="igrid i2">
      <div class="card"><h3>Qué cambió vs el periodo anterior</h3>${changes.length ? `<ul class="ichg">${changes.sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).map((x) => `<li><span>${x.label}</span><b>${x.v}</b><small class="muted">antes ${x.pv}</small><em class="${x.d >= 0 ? 'up' : 'down'}">${x.d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(x.d), 'dec')} %</em></li>`).join('')}</ul>` : '<p class="muted small">Nada cambió más de 20 %.</p>'}</div>
      <div class="ikpis k2">${kpi('Publicaciones', c.n, p.n)}${kpi('Alcance', c.reach, p.reach)}${kpi('Engagement', c.er, p.er, 'pct2')}${kpi('Seguidores ganados', c.net, p.net)}</div>
    </div>
    <div class="igrid">
      <div class="card"><h3>Hora</h3>${hours.length ? bars(hours) : '<p class="muted small">Falta la hora de publicación.</p>'}</div>
      <div class="card"><h3>Día</h3>${days.length ? bars(days) : '<p class="muted small">Muestra insuficiente.</p>'}</div>
      <div class="card"><h3>Formato</h3>${formats.length ? bars(formats, (f) => FORMAT_COLOR[f]) : '<p class="muted small">Muestra insuficiente.</p>'}</div>
    </div>
    <div class="card"><h3>Lo mejor del periodo</h3>${top.length ? `<div class="rank">${top.map((x, i) => `<div class="rank-row" data-post="${esc(x.id)}" role="button" tabindex="0"><div class="rank-n">${i + 1}</div>${thumb(x)}<div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)} <span>${esc(FORMATS[x.format] || '')}</span><span>· ${fmtDate(x.published_at)}</span></div></div><div class="rank-val">${idxTxt(x.idx)}<small>vs su promedio</small></div></div>`).join('')}</div>` : '<p class="muted small">Sin publicaciones en el periodo.</p>'}</div>
    <p class="small muted">Barras: alcance vs el promedio de cada cuenta (+28 % = llegó a 28 % más personas de lo habitual), últimos 6 meses, ${wide.length} publicaciones. Grupos con menos de ${MIN} publicaciones se ven en gris. Son asociaciones, no causas.</p>`;
}

// Por etapa del embudo: cada etapa se mide con lo que busca (alcance, guardar/compartir, clic/lead, conversación).
const STAGE = {
  reconocimiento: { goal: 'Que nos vean', key: 'reach', label: 'Alcance por post', kind: 'int' },
  consideracion: { goal: 'Que lo guarden y compartan', key: 'saves', label: 'Guardados por post', kind: 'int', key2: 'shares', label2: 'Compartidos por post' },
  conversion: { goal: 'Que hagan clic o se inscriban', key: 'clicks', label: 'Clics por post', kind: 'int', key2: 'profile_visits', label2: 'Visitas al perfil por post' },
  fidelizacion: { goal: 'Que conversen con nosotros', key: 'comments', label: 'Comentarios por post', kind: 'int', key2: 'er', label2: 'Engagement' },
};
function funnelAnalysis(ctx, accIds) {
  const inAcc = (x) => accIds.includes(x.account_id);
  const cur = filterPosts(ctx.enriched, ALL, ctx.p).filter(inAcc), prev = filterPosts(ctx.enriched, ALL, ctx.prev).filter(inAcc);
  const d6 = new Date(ctx.p.to + 'T00:00:00'); d6.setMonth(d6.getMonth() - 6);
  const wide = filterPosts(ctx.enriched, ALL, { from: d6.toISOString().slice(0, 10), to: ctx.p.to }).filter(inAcc).filter((x) => x.perf !== 'reciente');
  const val = (x, k) => (k === 'er' ? x.er : x.m[k]);
  const unl = cur.filter((x) => !x.funnel_stage).length;
  const cards = Object.keys(FUNNEL).map((st) => {
    const S = STAGE[st]; const xs = cur.filter((x) => x.funnel_stage === st), px = prev.filter((x) => x.funnel_stage === st), wx = wide.filter((x) => x.funnel_stage === st);
    const v = med(xs, (x) => val(x, S.key)), pv = med(px, (x) => val(x, S.key)), v2 = S.key2 ? med(xs, (x) => val(x, S.key2)) : null;
    const scoreBy = (x) => val(x, S.key);
    const fmts = groupBy2(wx, (x) => x.format, scoreBy).filter((r) => r.n >= MIN).sort((a, b) => b.v - a.v);
    const hrs = groupBy2(wx.filter((x) => x.published_time), (x) => blockOf(x.published_time), scoreBy).filter((r) => r.n >= MIN && r.k >= 0).sort((a, b) => b.v - a.v);
    const best = [...xs].filter((x) => isNum(scoreBy(x))).sort((a, b) => scoreBy(b) - scoreBy(a))[0];
    const d = isNum(v) && isNum(pv) && pv ? ((v - pv) / pv) * 100 : null;
    return `<div class="card fcard" style="--c:${FUNNEL_COLOR[st]}"><div class="fhead"><b>${FUNNEL[st]}</b><span>${S.goal}</span></div>
      <div class="fnum"><b>${xs.length}</b><small>publicaciones</small></div>
      <div class="fmet"><span>${S.label}</span><b>${isNum(v) ? fmt(v, S.kind) : '<span class="na">No disponible</span>'}</b>${isNum(d) ? `<small class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d), 'dec')} %</small>` : ''}</div>
      ${S.key2 ? `<div class="fmet sm"><span>${S.label2}</span><b>${isNum(v2) ? fmt(v2, S.key2 === 'er' ? 'pct2' : 'int') : '—'}</b></div>` : ''}
      <ul class="fbest"><li><span>Mejor formato</span><b>${fmts[0] ? esc(FORMATS[fmts[0].k] || fmts[0].k) : '—'}</b></li><li><span>Mejor franja</span><b>${hrs[0] ? `${HOUR_BLOCKS[hrs[0].k][2]} h` : '—'}</b></li></ul>
      ${best ? `<div class="fpost" data-post="${esc(best.id)}" role="button" tabindex="0">${thumb(best)}<div><small>La mejor</small><div class="rank-title">${esc(best.title)}</div></div></div>` : '<p class="small muted">Sin publicaciones con esta etapa.</p>'}</div>`;
  }).join('');
  return `${unl ? `<div class="banner fwarn">${ICONS.tag}<div><b>${unl} de ${cur.length} publicaciones no tienen etapa.</b> Sin etiqueta no se pueden medir aquí. <a href="#etiquetar">Etiquetar ahora →</a></div></div>` : ''}
    <div class="fgrid">${cards}</div>
    <p class="small muted">Cifras del periodo; "Mejor formato" y "Mejor franja" usan los últimos 6 meses con al menos ${MIN} publicaciones. ▲▼ frente al periodo anterior. Asociaciones, no causas.</p>`;
}
function groupBy2(xs, keyFn, valFn) {
  const g = new Map(); for (const x of xs) { const v = valFn(x); if (!isNum(v)) continue; const k = keyFn(x); if (k == null) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(v); }
  return [...g.entries()].map(([k, v]) => ({ k, n: v.length, v: median(v) }));
}

function postAnalysis(ctx, id) {
  const x = ctx.enriched.find((p) => p.id === id); if (!x) return '';
  const acc = accountOf(ctx.state, x.account_id);
  const same = ctx.enriched.filter((p) => p.account_id === x.account_id && p.id !== x.id && (x.format === 'historia') === (p.format === 'historia'));
  const rk = rankInAccount(ctx.enriched, x);
  const row = (l, k, kind = 'int') => { const v = x.m[k], m = med(same, (p) => p.m[k]); return isNum(v) || isNum(m) ? `<tr><td>${l}</td><td class="r"><b>${isNum(v) ? fmt(v, kind) : '—'}</b></td><td class="r muted">${isNum(m) ? fmt(m, kind) : '—'}</td><td class="r ${isNum(v) && isNum(m) && m ? (v >= m ? 'up' : 'down') : ''}">${isNum(v) && isNum(m) && m ? `${fmt(v / m, 'dec')}×` : ''}</td></tr>` : ''; };
  const fmts = groupIdx(same.filter((p) => p.perf !== 'reciente'), (p) => p.format, (f) => FORMATS[f] || f).filter((r) => r.n >= MIN);
  const hrs = groupIdx(same.filter((p) => p.published_time && p.perf !== 'reciente'), (p) => blockOf(p.published_time), (i) => `${HOUR_BLOCKS[i][2]} h`).filter((r) => r.n >= MIN);
  const myB = x.published_time ? blockOf(x.published_time) : -1;
  const notes = [];
  if (isNum(x.idx)) notes.push(x.idx >= 1.3 ? `Alcance <b>${idxTxt(x.idx)}</b> vs el promedio de ${esc(acc?.handle || 'su cuenta')}: está entre sus mejores.` : x.idx <= 0.7 ? `Alcance <b>${idxTxt(x.idx)}</b> vs el promedio de la cuenta: rindió menos.` : `Rindió como el promedio de la cuenta (${idxTxt(x.idx)}).`);
  if (rk) notes.push(`Puesto <b>${rk.pos} de ${rk.of}</b> por alcance en ${esc(acc?.handle || 'la cuenta')}.`);
  if (fmts.length >= 2) { const me = fmts.find((r) => r.k === x.format); if (me && fmts[0].k !== x.format) notes.push(`En esta cuenta el formato que mejor rinde es <b>${esc(fmts[0].label.toLowerCase())}</b> (${idxTxt(fmts[0].idx)}); ${esc(me.label.toLowerCase())} rinde ${idxTxt(me.idx)}.`); else if (me) notes.push(`${esc(me.label)} es el formato que mejor rinde en esta cuenta.`); }
  if (hrs.length >= 2 && myB >= 0) { const b = hrs[0]; notes.push(b.k === myB ? `Se publicó en la mejor franja de la cuenta (${b.label}).` : `Se publicó a las ${x.published_time}; la franja que mejor rinde en esta cuenta es <b>${b.label}</b> (${idxTxt(b.idx)}).`); }
  if (isNum(x.m.avg_watch_s) && isNum(x.duration_s) && x.duration_s > 0) notes.push(`Se vio en promedio ${fmt(x.m.avg_watch_s, 'sec')} de ${fmt(x.duration_s, 'sec')} (${Math.round((x.m.avg_watch_s / x.duration_s) * 100)} %).`);
  if (x.perf === 'reciente') notes.push('Tiene menos de 7 días: sus cifras aún pueden crecer.');
  return `<div class="card ipost"><div class="row between"><div class="row" style="gap:12px">${thumb(x)}<div><b>${esc(x.title)}</b><div class="rank-sub">${platBadge(x.platform)} <span>${esc(acc?.handle || '')}</span><span>· ${esc(FORMATS[x.format] || '')}</span><span>· ${fmtDate(x.published_at)}${x.published_time ? ` ${x.published_time}` : ''}</span> ${perfPill(x)}</div></div></div>
    <div class="row"><button class="btn sm" id="iOpen">Abrir ficha (y análisis con IA)</button><button class="btn sm" id="iPick">Elegir otra</button></div></div>
    ${impactExplain(x, acc?.handle)}
    <div class="igrid i2" style="margin-top:12px"><div><h3>Diagnóstico</h3><ul class="inotes">${notes.map((n) => `<li>${n}</li>`).join('') || '<li class="muted">Sin datos suficientes de la cuenta para comparar.</li>'}</ul></div>
    <div><h3>Frente al promedio de su cuenta</h3><table class="pc-table"><thead><tr><th></th><th class="r">Esta</th><th class="r">Promedio cuenta</th><th class="r"></th></tr></thead><tbody>
      ${row('Alcance', 'reach')}${row('Reproducciones', 'views')}${row('Segundos vistos', 'avg_watch_s', 'sec')}${row('Compartidos y envíos', 'shares')}${row('Guardados', 'saves')}${row('Comentarios', 'comments')}${row('Me gusta', 'likes')}${row('Visitas al perfil', 'profile_visits')}
    </tbody></table><p class="small muted">Promedio = mediana de las ${same.length} publicaciones de la misma cuenta${x.format === 'historia' ? ' (solo historias)' : ''}.</p></div></div></div>`;
}

export const insightsView = {
  render(ctx) {
    const s = ctx.state, L = ctx.local;
    if (!s.posts.length) return `<div class="page-head"><div><h1>Guía de contenido</h1></div></div><div class="card empty"><h3>Sin publicaciones</h3><p>Cargue datos desde el Inicio.</p><a class="btn primary" href="#actualizar">Cómo cargar datos</a></div>`;
    L.iMode ??= 'acc'; L.iScope ??= 'all'; L.iPlat ??= 'all';
    const inst = (a) => s.units.find((u) => u.id === a.unit_id)?.type === 'institucional';
    const live = s.accounts.filter((a) => s.posts.some((x) => x.account_id === a.id));
    const units = s.units.filter((u) => live.some((a) => a.unit_id === u.id)).sort((a, b) => (a.type === 'institucional' ? -1 : b.type === 'institucional' ? 1 : a.name.localeCompare(b.name)));
    const uName = (u) => u.name.replace(' (DEMO)', '').replace(/^Fac\. /, '');
    const sc = L.iScope;
    const ids = live.filter((a) => (L.iPlat === 'all' || a.platform === L.iPlat)
      && (sc === 'all' || (sc === 'ute' && inst(a)) || (sc === 'fac' && !inst(a)) || sc === `u:${a.unit_id}` || sc === `a:${a.id}`)).map((a) => a.id);
    const opt = (v, l) => `<option value="${esc(v)}" ${sc === v ? 'selected' : ''}>${esc(l)}</option>`;
    const scopeSel = `<select id="iScope" class="iscope">${opt('all', 'Toda la UTE')}${opt('ute', 'UTE oficial')}${opt('fac', 'Todas las facultades y unidades')}
      <optgroup label="Una facultad o unidad (todas sus redes)">${units.map((u) => opt(`u:${u.id}`, uName(u))).join('')}</optgroup>
      <optgroup label="Una cuenta">${units.map((u) => live.filter((a) => a.unit_id === u.id).map((a) => opt(`a:${a.id}`, `${uName(u)} · ${PLATFORMS[a.platform]}`)).join('')).join('')}</optgroup></select>`;
    const picker = `<div class="card isel"><div class="row" style="gap:12px;flex-wrap:wrap;align-items:flex-end">
        <div class="fsel"><label>¿Qué quiere analizar?</label>${scopeSel}</div>
        ${sc.startsWith('a:') ? '' : `<div class="fsel"><label>Red</label><div class="seg">${[['all', 'Todas'], ...Object.entries(PLATFORMS)].map(([k, l]) => `<button data-ip="${k}" class="${L.iPlat === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`}
        <span class="small muted" style="margin-left:auto">${ids.length} cuenta(s)</span></div></div>`;
    const body = !ids.length ? '<div class="card muted">No hay cuentas con publicaciones para esta selección.</div>' : L.iMode === 'fun' ? funnelAnalysis(ctx, ids) : accountsAnalysis(ctx, ids);
    return `<div class="page-head"><div><h1>Guía de contenido</h1></div></div>
      <div class="seg seg-lg" style="margin-bottom:12px">${[['acc', 'Resumen y próximos pasos'], ['fun', 'Por etapa del embudo'], ['post', 'Una publicación']].map(([k, l]) => `<button data-im="${k}" class="${L.iMode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${L.iMode !== 'post' ? picker + body
      : (L.iPost ? postAnalysis(ctx, L.iPost) : `<div class="card empty"><h3>Elija una publicación</h3><p>Se busca por fecha en un calendario.</p><button class="btn primary" id="iPick">Elegir publicación</button></div>`)}`;
  },
  after(el, ctx) {
    const L = ctx.local;
    bindPostClicks(el, ctx);
    el.querySelectorAll('[data-im]').forEach((b) => b.addEventListener('click', () => { L.iMode = b.dataset.im; ctx.rerender(); }));
    el.querySelectorAll('[data-ip]').forEach((b) => b.addEventListener('click', () => { L.iPlat = b.dataset.ip; ctx.rerender(); }));
    el.querySelector('#iScope')?.addEventListener('change', (e) => { L.iScope = e.target.value; if (L.iScope.startsWith('a:')) L.iPlat = 'all'; ctx.rerender(); });
    el.querySelector('#iPick')?.addEventListener('click', async () => { const id = await pickPost(ctx, L.iPost || null, 'Elegir publicación para analizar'); if (id) { L.iPost = id; ctx.rerender(); } });
    el.querySelector('#iOpen')?.addEventListener('click', () => openPost(L.iPost, ctx));
  },
};
