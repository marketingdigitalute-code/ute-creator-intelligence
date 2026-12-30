// Dashboard ejecutivo: de lo macro (toda la UTE) a lo micro (una red, una cuenta, una publicación).
// Pocas palabras, cifras grandes, gráficos y tablas. Nada se inventa: sin dato = "No disponible".
import { esc, fmt, isNum, platBadge, thumb, fmtDate, PLAT_COLOR, SERIES } from '../ui/components.js';
import { lineChart, barChart, doughnut, mountSparks } from '../ui/charts.js';
import { median, accountGrowth, snapshotAtOrBefore } from '../core/metrics.js';
import { filterPosts, snapsByAccount, PLATFORMS, FORMATS, FORMAT_COLOR, FUNNEL, FUNNEL_COLOR } from '../core/analytics.js';
import { bindPostClicks } from './shared.js';
import { topTriple, topBoard, bindTopBoard, TOP_METRICS } from './tops.js';
import { rankAccounts } from '../core/query.js';
import { drillAttr, bindDrills } from './drill.js';
import { planDash } from './plan.js';
import { facultyPicker, facultySection, bindFaculties, pickableUnits, unitName } from './faculties.js';
import { store } from '../core/store.js';
import { pendingCount } from './comments.js';
let DRILL_POSTS = [], DRILL_PERIOD = '';

const ALL = { platform: 'all', unit: 'all', creator: 'all', format: 'all', funnel: 'all' };
const sum = (xs, f) => { const v = xs.map(f).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const med = (xs, f) => { const v = xs.map(f).filter(isNum); return v.length ? median(v) : null; };
const erOf = (xs) => { const ok = xs.filter((x) => isNum(x.interactions) && isNum(x.m.reach) && x.m.reach > 0); const r = sum(ok, (x) => x.m.reach); return r ? (sum(ok, (x) => x.interactions) / r) * 100 : null; };
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const AGE_ORDER = ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'];
const SECTIONS = [['dImp', 'Impacto por red'], ['dCom', 'Comunidad'], ['dEng', 'Engagement'], ['dCon', 'Contenido'], ['dAud', 'Audiencia'], ['dFun', 'Embudo'], ['dEvo', 'Mes a mes'], ['dPlan', 'Plan de contenido']];

const isInst = (s, a) => s.units.find((u) => u.id === a.unit_id)?.type === 'institucional';
const unitShort = (s, a) => (s.units.find((u) => u.id === a.unit_id)?.name || '').replace(' (DEMO)', '');

function months12(to) {
  const [y, m] = to.split('-').map(Number); const out = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(y, m - 1 - i, 1); const yy = d.getFullYear(), mm = d.getMonth();
    out.push({ key: `${yy}-${String(mm + 1).padStart(2, '0')}`, label: `${MES[mm]} ${String(yy).slice(2)}`, from: `${yy}-${String(mm + 1).padStart(2, '0')}-01`, to: new Date(yy, mm + 1, 0).toISOString().slice(0, 10) }); }
  const last = out[out.length - 1]; if (to < last.to) { last.partial = Number(to.slice(8, 10)); }
  return out;
}


/** Lo más destacado del periodo elegido, dentro del alcance elegido (facultad/red/creador/cuenta). */
function highlights(ctx, D) {
  const rec = D.cur; if (!rec.length) return '';
  const top = (k) => rec.filter((x) => isNum(x.m[k]) && x.m[k] > 0).sort((a, b) => b.m[k] - a.m[k])[0];
  const box = (label, k, unit) => { const x = top(k);
    return `<div class="hl" ${x ? `data-post="${esc(x.id)}" role="button" tabindex="0"` : ''}><div class="hl-k">${label}</div>${x ? `${thumb(x)}<div class="hl-t">${esc(x.title || 'Sin título')}</div><div class="hl-s">${platBadge(x.platform)} <b>${fmt(x.m[k], 'int')}</b> ${unit} · ${fmtDate(x.published_at)}</div>` : '<div class="hl-na">No disponible</div>'}</div>`; };
  const pend = pendingCount(ctx);
  return `<section class="dsec dhl"><h2>Lo más destacado del periodo</h2>
    ${pend ? `<div class="hl-sum"><a href="#comentarios" class="hl-alert">${pend} ${pend === 1 ? 'publicación' : 'publicaciones'} con comentarios sin gestionar ›</a></div>` : ''}
    <div class="hl-grid">${box('Más alcance', 'reach', 'de alcance')}${box('Más guardados', 'saves', 'guardados')}${box('Más compartidos', 'shares', 'compartidos')}${box('Más comentados', 'comments', 'comentarios')}</div></section>`;
}

/** Todo lo que el dashboard necesita, para el alcance elegido. */
function compute(ctx) {
  const s = ctx.state, L = ctx.local;
  const all = s.accounts.filter((a) => s.posts.some((x) => x.account_id === a.id) || s.account_snapshots.some((x) => x.account_id === a.id));
  const crSet = L.dCr ? new Set((s.creator_accounts || []).filter((x) => x.creator_id === L.dCr).map((x) => x.account_id)) : null;
  const accs = all.filter((a) => (L.dPlat === 'all' || a.platform === L.dPlat) && (!L.dUnits?.length || L.dUnits.includes(a.unit_id)) && (!crSet || crSet.has(a.id)) && (!L.dAcc || a.id === L.dAcc));
  const ids = new Set(accs.map((a) => a.id));
  const cur = filterPosts(ctx.enriched, ALL, ctx.p).filter((x) => ids.has(x.account_id));
  const prev = filterPosts(ctx.enriched, ALL, ctx.prev).filter((x) => ids.has(x.account_id));
  const snaps = snapsByAccount(s);
  const growth = (p) => accs.map((a) => ({ a, ...accountGrowth(snaps.get(a.id) || [], p) }));
  const gCur = growth(ctx.p), gPrev = growth(ctx.prev);
  const fol = (g) => { const both = g.filter((r) => isNum(r.start) && isNum(r.end)); const st = sum(both, (r) => r.start), en = sum(both, (r) => r.end);
    // Neto: por fotos (final − inicial) cuando hay dos fotos; si no, ganados − perdidos del periodo (Instagram por día).
    const net = sum(g, (r) => (isNum(r.start) && isNum(r.end) ? r.end - r.start : r.net));
    return { end: sum(g, (r) => r.end), net, pct: isNum(st) && st > 0 ? ((en - st) / st) * 100 : null, visits: sum(g, (r) => r.profile_visits) }; };
  const ms = months12(ctx.p.to);
  const byMonth = ms.map((mo) => {
    const xs = filterPosts(ctx.enriched, ALL, mo).filter((x) => ids.has(x.account_id));
    const fp = {}; let tot = null;
    for (const a of accs) { const sn = snapshotAtOrBefore(snaps.get(a.id) || [], mo.to); if (sn && sn.date >= mo.from && isNum(sn.followers)) { fp[a.platform] = (fp[a.platform] ?? 0) + sn.followers; tot = (tot ?? 0) + sn.followers; } }
    const net = sum(accs, (a) => { const g = accountGrowth(snaps.get(a.id) || [], mo); return isNum(g.start) && isNum(g.end) ? g.end - g.start : g.net; });
    const inMo = accs.flatMap((a) => (snaps.get(a.id) || []).filter((z) => z.date >= mo.from && z.date <= mo.to));
    const paidXs = xs.filter((x) => isNum(x.m.reach_paid) && isNum(x.m.reach));
    return { ...mo, xs, n: xs.length, reach: sum(xs, (x) => x.m.reach), views: sum(xs, (x) => x.m.views), inter: sum(xs, (x) => x.interactions), er: erOf(xs), shares: sum(xs, (x) => x.m.shares), saves: sum(xs, (x) => x.m.saves), comments: sum(xs, (x) => x.m.comments), visits: sum(inMo, (z) => z.profile_visits), reachMed: med(xs, (x) => x.m.reach), idxMed: med(xs, (x) => x.idx), paid: paidXs.length ? sum(paidXs, (x) => x.m.reach_paid) : null, organic: paidXs.length ? sum(paidXs, (x) => x.m.reach - x.m.reach_paid) : null, watch: med(xs, (x) => x.m.avg_watch_s), fp, fol: tot, net };
  });
  const snapIn = (p) => accs.flatMap((a) => (snaps.get(a.id) || []).filter((z) => z.date >= p.from && z.date <= p.to));
  // Seguidores vs periodo anterior: solo cuentas con dato en AMBOS periodos (si una cuenta no tenía foto antes, no infla la variación).
  const fc = fol(gCur), fp = fol(gPrev);
  const pairs = gCur.map((r, i) => [r.end, gPrev[i]?.end]).filter(([a, b]) => isNum(a) && isNum(b));
  const curB = sum(pairs, (x) => x[0]), prevB = sum(pairs, (x) => x[1]);
  const netOf = (r) => (isNum(r.start) && isNum(r.end) ? r.end - r.start : r.net);
  // Neto: solo se compara si todas las cuentas con dato ahora también lo tenían antes; si no, la variación sería engañosa.
  fp.netCmp = gCur.every((r, i) => !isNum(netOf(r)) || isNum(netOf(gPrev[i] || {}))) ? fp.net : null;
  fp.endCmp = isNum(fc.end) && curB && isNum(prevB) ? fc.end * (prevB / curB) : null;
  return { s, all, accs, ids, cur, prev, gCur, fc, fp, ms: byMonth, sc: snapIn(ctx.p), sp: snapIn(ctx.prev) };
}

function audience(s, accs, gCur) {
  // Última foto de "seguidores" por cuenta; promedio ponderado por seguidores (solo cuentas que reportan la dimensión).
  const w = new Map(gCur.map((r) => [r.a.id, r.end]));
  const latest = (id) => { const rows = s.audiences.filter((r) => r.account_id === id && r.audience_type === 'seguidores'); const d = rows.reduce((m, r) => (r.date > m ? r.date : m), ''); return rows.filter((r) => r.date === d); };
  const per = accs.map((a) => ({ a, rows: latest(a.id), w: isNum(w.get(a.id)) ? w.get(a.id) : 1 })).filter((x) => x.rows.length);
  const dim = (k) => {
    const rep = per.filter((x) => x.rows.some((r) => r.dimension === k)); if (!rep.length) return { rows: [], n: 0 };
    const W = rep.reduce((t, x) => t + x.w, 0); const acc = new Map();
    for (const x of rep) for (const r of x.rows) if (r.dimension === k && isNum(r.value_pct)) acc.set(r.key, (acc.get(r.key) || 0) + (r.value_pct * x.w) / W);
    return { rows: [...acc.entries()].map(([key, v]) => ({ key, v })), n: rep.length };
  };
  const date = per.map((x) => x.rows[0]?.date).sort().pop();
  return { gen: dim('genero'), age: dim('edad'), city: dim('ciudad'), country: dim('pais'), hour: dim('actividad_hora'), day: dim('actividad_dia'), date, nAcc: accs.length };
}

const dl = (v, pv) => (isNum(v) && isNum(pv) && pv ? ((v - pv) / Math.abs(pv)) * 100 : null);
// Vistas del Dashboard: primero cómo va todo, luego pieza por pieza, luego quién va primero.
const TABS = [['global', 'Global', 'Cómo va todo'], ['post', 'Por post', 'Qué se publicó y cómo le fue'], ['rank', 'Rankings', 'Qué funcionó mejor']];
const tabBar = (cur) => `<div class="dtabs" role="group" aria-label="Vista del Dashboard">${TABS.map(([k, l, d]) => `<button data-dtab="${k}" class="${cur === k ? 'on' : ''}" aria-pressed="${cur === k}"><b>${l}</b><span>${d}</span></button>`).join('')}</div>`;

/** Cifra principal con su significado escrito debajo: se entiende sin conocer la métrica. */
function bigTile(label, what, v, pv, kind = 'int', sign = false) {
  const d = dl(v, pv);
  return `<div class="dt dbig${drillAttr(label) ? ' drill' : ''}"${drillAttr(label)}><span>${label}</span><b>${isNum(v) ? (sign && v > 0 ? '+' : '') + fmt(v, kind) : '<span class="na">No disponible</span>'}</b>
    ${isNum(d) ? `<small class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d), 'dec')} % vs antes</small>` : ''}<p>${what}</p></div>`;
}
/** El resultado del periodo en dos frases. */
function say(ctx, who, c, p) {
  if (!c.n) return `<p class="ask-say"><b>${esc(who)}</b> no tiene publicaciones cargadas en este periodo. Elija otro periodo arriba.</p>`;
  const d = dl(c.reach, p.reach);
  return `<p class="ask-say"><b>${esc(who)}</b> hizo <b>${fmt(c.n, 'int')}</b> ${c.n === 1 ? 'publicación' : 'publicaciones'}${isNum(c.reach) ? `, con un alcance acumulado de <b>${fmt(c.reach, 'int')}</b>` : ''}${isNum(c.er) ? `. Por cada 100 cuentas alcanzadas hubo <b>${fmt(c.er, 'dec')}</b> interacciones` : ''}.${isNum(d) ? ` El alcance ${d >= 0 ? 'subió' : 'bajó'} <b>${fmt(Math.abs(d), 'int')} %</b> frente al periodo anterior.` : ''}</p>`;
}
/** Ranking de cuentas con la misma métrica elegida en el ranking de publicaciones. */
function accountBoard(ctx, D) {
  const k = ctx.local.tpM, label = TOP_METRICS[k][0]; const rows = rankAccounts(ctx.state, ctx.enriched, D.accs, ctx.p, k); if (rows.length < 2) return '';
  return `<section class="dsec"><h2>Ranking de cuentas por ${esc(label.toLowerCase())}</h2><div class="card"><div class="table-wrap"><table class="ctab ask-r"><thead><tr><th>#</th><th>Cuenta</th><th class="r">${esc(label)}</th><th class="r">Publ.</th><th class="r">Alcance por publ.</th><th class="r">Engagement</th><th></th></tr></thead><tbody>
    ${rows.map((x, i) => `<tr><td class="muted">${i + 1}</td><td>${platBadge(x.a.platform)} <b>${esc(x.a.handle)}</b></td><td class="r"><b class="tp-big">${isNum(x.v) ? fmt(x.v, 'int') : '—'}</b></td><td class="r">${x.n}</td><td class="r">${isNum(x.reach_med) ? fmt(x.reach_med, 'int') : '—'}</td><td class="r">${isNum(x.er) ? fmt(x.er, 'pct2') : '—'}</td><td class="r"><button class="btn sm" data-dacc="${esc(x.a.id)}">Ver cuenta</button></td></tr>`).join('')}
  </tbody></table></div><p class="small muted keep">El total favorece a la cuenta más grande y a la que más publica. Para comparar cuentas de distinto tamaño mire el engagement.</p></div></section>`;
}
function tile(label, v, pv, kind = 'int', spark = null, color = '#0F4495', suf = '') {
  if (!isNum(v)) return '';
  const d = dl(v, pv);
  return `<div class="dt${drillAttr(label) ? ' drill' : ''}"${drillAttr(label)}><span>${label}</span><b>${isNum(v) ? fmt(v, kind) + suf : '<span class="na">No disponible</span>'}</b>
    <small class="${isNum(d) ? (d >= 0 ? 'up' : 'down') : 'muted'}">${isNum(d) ? `${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d), 'dec')} %` : '—'}</small>
    ${spark && spark.filter(isNum).length > 1 ? `<div class="dspark"><canvas data-spark='${esc(JSON.stringify({ values: spark, color }))}'></canvas></div>` : ''}</div>`;
}
const card = (title, body, cls = '') => (body && !/^<div class="dkpis[^"]*"><\/div>$/.test(body) ? `<div class="card dcard ${cls}"><h3>${title}</h3>${body}</div>` : '');
const cv = (id, cls = '') => `<div class="chart ${cls}"><canvas id="${id}"></canvas></div>`;
const na = () => ''; // Sin dato: el bloque no se muestra

// Matriz facultad × red: cada celda es una cuenta (clic = bajar a esa cuenta). "Falta" = no hay cuenta registrada.
function matrix(ctx, D, accRows) {
  const s = ctx.state, L = ctx.local;
  const plats = L.dPlat === 'all' ? Object.keys(PLATFORMS) : [L.dPlat];
  const units = s.units.filter((u) => u.active !== false && (!L.dUnits.length || L.dUnits.includes(u.id))
    && (u.type === 'facultad' || u.type === 'institucional' || s.accounts.some((a) => a.unit_id === u.id)));
  const order = { institucional: 0, facultad: 1, posgrado: 2, educacion_continua: 3, otra: 4 };
  units.sort((a, b) => (order[a.type] ?? 9) - (order[b.type] ?? 9) || a.name.localeCompare(b.name));
  const byAcc = new Map(accRows.map((r) => [r.a.id, r]));
  let missing = 0;
  const rows = units.map((u) => `<tr><th>${esc(u.name.replace(' (DEMO)', '').replace(/^Fac\. /, ''))}</th>${plats.map((pk) => {
    const a = s.accounts.find((x) => x.unit_id === u.id && x.platform === pk);
    if (!a) { missing++; return '<td><span class="dmx none">Falta</span></td>'; }
    const r = byAcc.get(a.id);
    if (!r) return `<td><span class="dmx none">Sin datos</span></td>`;
    return `<td><button class="dmx" data-dacc="${esc(a.id)}" title="${esc(a.handle)}"><b>${isNum(r.end) ? fmt(r.end, 'int') : '—'}</b><small class="${isNum(r.net) ? (r.net >= 0 ? 'up' : 'down') : ''}">${isNum(r.net) ? (r.net >= 0 ? '+' : '') + fmt(r.net, 'int') : ''}</small><em>${r.n} publ.</em></button></td>`;
  }).join('')}</tr>`).join('');
  return `<div class="card dcard"><h3>Seguidores por facultad y red </h3>
    <div class="table-wrap"><table class="dmatrix"><thead><tr><th></th>${plats.map((pk) => `<th>${platBadge(pk)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    ${missing ? `<p class="small muted" style="margin:8px 0 0">${missing} sin cuenta registrada. <a href="#configuracion">Agregar →</a></p>` : ''}</div>`;
}

// Publicaciones del periodo: cuántas, qué día, quién las hizo, en qué cuenta y cómo les fue.
const DOW1 = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DOWL = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const dowOf = (d) => (new Date(d + 'T12:00:00').getDay() + 6) % 7;
const vsTxt = (idx) => (isNum(idx) ? `${idx >= 1 ? '+' : '−'}${fmt(Math.abs((idx - 1) * 100), 'int')} %` : '—');
const PERF = { alto: ['Rindió más que su promedio', 'up'], medio: ['En su promedio', ''], bajo: ['Rindió menos que su promedio', 'down'], reciente: ['Aún sumando alcance', ''] };
function postsSection(ctx, cur) {
  const L = ctx.local, s = ctx.state; L.dpSort ??= 'reach'; L.dpFmt ??= 'all'; L.dpN ??= 24; L.dpDay ??= null; L.dpCr ??= 'all'; L.dpAc ??= 'all';
  if (!cur.length) return '<div class="card muted">No hay publicaciones en este periodo.</div>';
  const crName = (id) => (id ? (s.creators.find((c) => c.id === id)?.name || '—').replace(' (DEMO)', '') : 'Sin asignar');
  const accOf = (id) => s.accounts.find((a) => a.id === id);
  // Filtros combinados; cada lista cuenta con los demás filtros aplicados (sin el suyo propio).
  const pass = (x, skip) => (skip === 'fmt' || L.dpFmt === 'all' || x.format === L.dpFmt) && (skip === 'day' || !L.dpDay || x.published_at === L.dpDay)
    && (skip === 'cr' || L.dpCr === 'all' || (x.creator_id || 'none') === L.dpCr) && (skip === 'ac' || L.dpAc === 'all' || x.account_id === L.dpAc);
  const fil = cur.filter((x) => pass(x));
  const exCr = cur.filter((x) => pass(x, 'cr')), exAc = cur.filter((x) => pass(x, 'ac')), exFmt = cur.filter((x) => pass(x, 'fmt')), exDay = cur.filter((x) => pass(x, 'day'));
  // Días del periodo
  const days = []; for (let d = ctx.p.from; d <= ctx.p.to; d = new Date(Date.parse(d + 'T12:00:00') + 864e5).toISOString().slice(0, 10)) days.push(d);
  const perDay = new Map(days.map((d) => [d, 0])); for (const x of exDay) perDay.set(x.published_at, (perDay.get(x.published_at) || 0) + 1);
  const maxD = Math.max(1, ...perDay.values());
  // Creadores
  const crs = [...new Set(exCr.map((x) => x.creator_id || 'none').concat(L.dpCr !== 'all' ? [L.dpCr] : []))].map((id) => { const xs = exCr.filter((x) => (x.creator_id || 'none') === id); return { id, name: crName(id === 'none' ? null : id), n: xs.length, reach: sum(xs, (x) => x.m.reach) }; }).sort((a, b) => b.n - a.n);
  const accs = [...new Set(exAc.map((x) => x.account_id).concat(L.dpAc !== 'all' ? [L.dpAc] : []))].map((id) => ({ id, a: accOf(id), n: exAc.filter((x) => x.account_id === id).length })).sort((a, b) => b.n - a.n);
  const fmts = Object.keys(FORMATS).filter((f) => cur.some((x) => x.format === f));
  const key = { date: (x) => x.published_at + (x.published_time || ''), reach: (x) => x.m.reach ?? -1, idx: (x) => x.idx ?? -1, inter: (x) => x.interactions ?? -1 }[L.dpSort];
  const list = [...fil].sort((a, b) => (key(b) > key(a) ? 1 : key(b) < key(a) ? -1 : 0));
  const shown = list.slice(0, L.dpN);
  const active = [L.dpDay && [`${+L.dpDay.slice(8)} ${MES[+L.dpDay.slice(5, 7) - 1]}`, 'day'], L.dpCr !== 'all' && [crName(L.dpCr === 'none' ? null : L.dpCr), 'cr'], L.dpAc !== 'all' && [accOf(L.dpAc)?.handle, 'ac'], L.dpFmt !== 'all' && [FORMATS[L.dpFmt], 'fmt']].filter(Boolean);
  return `<div class="pub-top">
      <div class="pub-big"><b>${fil.length}</b><span>${fil.length === 1 ? "publicación" : "publicaciones"}${active.length ? ' con este filtro' : ''}</span><small>de ${cur.length} en el periodo · ${new Set(fil.map((x) => x.creator_id).filter(Boolean)).size} creadores · ${new Set(fil.map((x) => x.account_id)).size} cuentas</small></div>
      <div class="pub-fmt">${fmts.map((f) => { const n = exFmt.filter((x) => x.format === f).length; return `<button data-dpf="${f}" class="${L.dpFmt === f ? 'on' : ''}" style="--fc:${FORMAT_COLOR[f]}"><b>${n}</b><span>${FORMATS[f]}</span></button>`; }).join('')}</div>
    </div>
    <details class="card dfold" id="dpFold" ${L.dpOpen || L.dpDay || L.dpCr !== 'all' || L.dpAc !== 'all' ? 'open' : ''}><summary><b>Filtrar por día, creador o cuenta</b></summary>
    <div class="card dcard"><h3>¿Qué día se publicó?</h3>
      <div class="pub-days">${days.map((d) => { const n = perDay.get(d) || 0; const w = dowOf(d); return `<button class="pd ${L.dpDay === d ? 'on' : ''} ${w >= 5 ? 'we' : ''}" data-dpd="${d}" ${n ? '' : 'disabled'} title="${DOWL[w]} ${+d.slice(8)}: ${n} publ."><span class="pdn">${n || ''}</span><i style="height:${Math.round((n / maxD) * 100)}%"></i><span class="pdl">${+d.slice(8)}</span><span class="pdw">${DOW1[w]}</span></button>`; }).join('')}</div></div>
    <div class="dgrid g2">
      <div class="card dcard"><h3>¿Quién publicó?</h3><div class="pub-who">${crs.map((c) => `<button data-dpc="${esc(c.id)}" class="${L.dpCr === c.id ? 'on' : ''}"><span>${esc(c.name)}</span><i style="width:${Math.round((c.n / Math.max(1, crs[0].n)) * 100)}%"></i><b>${c.n}</b></button>`).join('')}</div></div>
      <div class="card dcard"><h3>¿En qué cuenta?</h3><div class="pub-who">${accs.map((r) => `<button data-dpa="${esc(r.id)}" class="${L.dpAc === r.id ? 'on' : ''}"><span>${platBadge(r.a?.platform)} ${esc(r.a?.handle || '')}</span><i style="width:${Math.round((r.n / Math.max(1, accs[0].n)) * 100)}%"></i><b>${r.n}</b></button>`).join('')}</div></div>
    </div></details>
    <div class="row between dpbar"><div class="pub-active">${active.length ? active.map(([l, k]) => `<button class="chip-x" data-dpx="${k}">${esc(l)} ✕</button>`).join('') + '<button class="btn ghost sm" data-dpx="all">Quitar filtros</button>' : '<span class="small muted">Sin filtros</span>'}</div>
      <div class="seg">${[['date', 'Más recientes'], ['reach', 'Más alcance'], ['inter', 'Más interacciones'], ['idx', 'Mejor vs su promedio']].map(([k, l]) => `<button data-dps="${k}" class="${L.dpSort === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="dpgrid">${shown.map((x) => { const a = accOf(x.account_id); const pf = PERF[x.perf];
      return `<div class="dpc" data-post="${esc(x.id)}" role="button" tabindex="0">
        <div class="dpimg" style="--fc:${FORMAT_COLOR[x.format] || '#999'}">${x.thumbnail_url && /^(https:\/\/|data:image\/)/.test(x.thumbnail_url) ? `<img src="${esc(x.thumbnail_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span>${esc(FORMATS[x.format] || '')}</span>`}<i>${esc(FORMATS[x.format] || '')}</i><em>${DOWL[dowOf(x.published_at)]} ${+x.published_at.slice(8)} ${MES[+x.published_at.slice(5, 7) - 1]}${x.published_time ? ` · ${x.published_time}` : ''}</em></div>
        <div class="dpb"><div class="dpt">${esc(x.title)}</div>
          <div class="dpwho"><span>${esc(crName(x.creator_id))}</span><span>${platBadge(x.platform)} ${esc(a?.handle || '')}</span></div>
          <div class="dpnums"><div><small>Alcance</small><b>${isNum(x.m.reach) ? fmt(x.m.reach, 'int') : '—'}</b></div><div><small>Interacciones</small><b>${isNum(x.interactions) ? fmt(x.interactions, 'int') : '—'}</b></div></div>
          ${pf ? `<div class="dpperf ${pf[1]}">${isNum(x.idx) ? `<b>${vsTxt(x.idx)}</b> ` : ''}${pf[0]}</div>` : ''}</div></div>`; }).join('')}</div>
    ${list.length > shown.length ? `<div style="text-align:center;margin-top:12px"><button class="btn" id="dpMore">Ver más (${list.length - shown.length})</button></div>` : ''}`;
}

// Impacto por red: qué se publicó, si funcionó frente al promedio de la propia cuenta, qué alcance e interacciones logró
// y si se respondieron los comentarios. Sin dato = se dice por qué, no se rellena.
const NO_CM = { facebook: 'Facebook: las respuestas a comentarios se revisan desde el 9 dic 2026; aparecen tras la próxima sincronización.', tiktok: 'TikTok: la API no entrega respuestas a comentarios.', youtube: 'YouTube: no conectado por API.', linkedin: 'LinkedIn: no conectado por API.' };
function impactSection(ctx, cur, prev, accs) {
  const s = ctx.state;
  const plats = Object.keys(PLATFORMS).filter((pk) => cur.some((x) => x.platform === pk) || prev.some((x) => x.platform === pk) || accs.some((a) => a.platform === pk));
  if (!plats.length) return '<div class="card muted">No hay publicaciones en este periodo.</div>';
  const accOf = (id) => s.accounts.find((a) => a.id === id);
  const dTxt = (v, pv) => { const d = dl(v, pv); return isNum(d) ? `<small class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d), 'int')} % vs periodo anterior</small>` : '<small class="muted">sin comparación</small>'; };
  const num = (l, v, pv, kind = 'int', pk = '') => `<div class="imn${drillAttr(l) ? ' drill' : ''}"${drillAttr(l, pk)}><span>${l}</span><b>${isNum(v) ? fmt(v, kind) : '<span class="na">No disponible</span>'}</b>${isNum(v) ? dTxt(v, pv) : ''}</div>`;
  const mini = (x, good) => { const a = accOf(x.account_id); return `<div class="dpost" data-post="${esc(x.id)}" role="button" tabindex="0">${thumb(x)}<div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub"><span>${esc(a?.handle || '')}</span><span>· ${esc(FORMATS[x.format] || '')}</span><span>· ${fmtDate(x.published_at)}</span></div></div><div class="rank-val"><span class="${good ? 'up' : 'down'}">${vsTxt(x.idx)}</span><small>${isNum(x.m.reach) ? fmt(x.m.reach, 'int') + ' alcance' : ''}</small></div></div>`; };
  const cards = plats.map((pk) => {
    const xs = cur.filter((x) => x.platform === pk), px = prev.filter((x) => x.platform === pk);
    if (!xs.length && !px.length) { const nA = accs.filter((a) => a.platform === pk).length; const why = pk === 'facebook' && !s.posts.some((x) => x.platform === 'facebook') ? 'Todavía no se pueden leer las publicaciones de las páginas: la app de Meta necesita el permiso pages_read_user_content. Mientras tanto solo se miden los seguidores.' : 'Sin publicaciones en este periodo.';
      return `<div class="card dcard imp" style="--pc:${PLAT_COLOR[pk] || '#0F4495'}"><div class="imp-h">${platBadge(pk)}<h3>${esc(PLATFORMS[pk])}</h3><span class="imp-n"><b>—</b> ${nA} ${nA === 1 ? 'cuenta' : 'cuentas'}</span></div><p class="imp-v">${esc(why)}</p></div>`; }
    const cnt = (k) => xs.filter((x) => x.perf === k).length;
    const alto = cnt('alto'), medio = cnt('medio'), bajo = cnt('bajo'), rec = cnt('reciente'), sinBase = xs.length - alto - medio - bajo - rec;
    const judged = alto + medio + bajo;
    const seg = [[alto, '#2F7D5B', 'Funcionó (sobre su promedio)'], [medio, '#9AA5B1', 'En su promedio'], [bajo, '#C2412D', 'Por debajo de su promedio'], [rec, '#5B8DD6', 'Aún sumando (menos de 7 días)'], [sinBase, '#D9DEE4', 'Sin base para comparar']].filter((r) => r[0] > 0);
    const verdict = judged ? `De ${judged} publicaciones evaluables, <b>${alto}</b> funcionaron por encima del promedio de su cuenta (${fmt((alto / judged) * 100, 'int')} %) y <b>${bajo}</b> ${bajo === 1 ? 'quedó' : 'quedaron'} por debajo.` : 'Todavía no hay publicaciones con base suficiente para decir si funcionaron.';
    const reach = sum(xs, (x) => x.m.reach), preach = sum(px, (x) => x.m.reach);
    const inter = sum(xs, (x) => x.interactions), pinter = sum(px, (x) => x.interactions);
    const com = sum(xs, (x) => x.m.comments), pcom = sum(px, (x) => x.m.comments);
    const cmAll = xs.filter((x) => x.cm && isNum(x.cm.comments_top));
    const withCm = cmAll.filter((x) => isNum(x.cm.answered));
    const top = sum(withCm, (x) => x.cm.comments_top), ans = sum(withCm, (x) => x.cm.answered);
    const pend = withCm.filter((x) => x.cm.status === 'pendiente').length, gest = withCm.filter((x) => x.cm.status === 'gestionado').length;
    const cmBox = withCm.length ? (top ? `<div class="imc"><div class="imc-h"><b>${fmt(ans, 'int')} de ${fmt(top, 'int')}</b> comentarios respondidos <span class="${ans / top >= 0.8 ? 'up' : ans / top >= 0.4 ? '' : 'down'}">(${fmt((ans / top) * 100, 'int')} %)</span></div><div class="spl-bar"><i style="width:${(ans / top) * 100}%;background:#2F7D5B"></i><i style="width:${100 - (ans / top) * 100}%;background:#C2412D"></i></div><small class="muted">${fmt(top - ans, 'int')} sin respuesta en ${pend} ${pend === 1 ? 'publicación' : 'publicaciones'}${gest ? ` · ${gest} gestionadas a mano` : ''} · <a href="#" data-open-alerts onclick="event.preventDefault()">ver y gestionar</a> · revisado ${fmtDate(withCm.map((x) => x.cm.checked_at).sort().pop().slice(0, 10))}</small></div>` : '<div class="imc"><small class="muted">Las publicaciones revisadas no tienen comentarios de personas.</small></div>')
      : cmAll.length ? `<div class="imc"><div class="imc-h"><b>${fmt(sum(cmAll, (x) => x.cm.comments_top), 'int')}</b> comentarios de personas en ${cmAll.length} ${cmAll.length === 1 ? 'publicación' : 'publicaciones'}</div><small class="muted">¿Se respondieron? <b>No disponible</b>: Meta solo dice quién respondió si el token tiene el permiso instagram_manage_comments.</small></div>`
      : `<div class="imc"><small class="muted">${pk === 'instagram' ? (isNum(com) && com > 0 ? 'Respondidos: se calcula en la próxima sincronización automática (cada hora).' : 'Sin comentarios en el periodo.') : esc(NO_CM[pk] || 'Respuestas a comentarios no disponibles.')}</small></div>`;
    const ranked = xs.filter((x) => isNum(x.idx) && x.perf !== 'reciente').sort((a, b) => b.idx - a.idx);
    return `<div class="card dcard imp" style="--pc:${PLAT_COLOR[pk] || '#0F4495'}">
      <div class="imp-h">${platBadge(pk)}<h3>${esc(PLATFORMS[pk])}</h3><span class="imp-n"><b>${xs.length}</b> ${xs.length === 1 ? 'publicación' : 'publicaciones'} ${dTxt(xs.length, px.length)}</span></div>
      <div class="imp-bar">${seg.map(([n, col, l]) => `<i style="flex:${n};background:${col}" title="${l}: ${n}"></i>`).join('')}</div>
      <div class="imp-leg">${seg.map(([n, col, l]) => `<span><i class="dot" style="background:${col}"></i>${l} <b>${n}</b></span>`).join('')}</div>
      <p class="imp-v">${verdict}</p>
      <div class="imp-nums">${num('Alcance', reach, preach, 'int', pk)}${num('Interacciones', inter, pinter, 'int', pk)}${num('Engagement', erOf(xs), erOf(px), 'pct2', pk)}${num('Comentarios', com, pcom, 'int', pk)}</div>
      ${cmBox}
      ${ranked.length >= 2 ? `<div class="imp-best"><div><h4>Lo que mejor funcionó</h4>${mini(ranked[0], true)}</div><div><h4>Lo que menos funcionó</h4>${mini(ranked[ranked.length - 1], false)}</div></div>` : ''}
    </div>`;
  }).join('');
  const pendList = cur.filter((x) => x.cm && x.cm.status === 'pendiente').sort((a, b) => b.cm.unanswered - a.cm.unanswered || (b.published_at > a.published_at ? 1 : -1)).slice(0, 8);
  const pendCard = pendList.length ? `<div class="card dcard"><h3>Comentarios sin gestionar <a class="small" href="#" data-open-alerts onclick="event.preventDefault()">ver todos y gestionar →</a></h3><div class="dposts">${pendList.map((x) => { const a = accOf(x.account_id); return `<div class="dpost" data-post="${esc(x.id)}" role="button" tabindex="0">${thumb(x)}<div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)} <span>${esc(a?.handle || '')}</span><span>· ${fmtDate(x.published_at)}</span>${x.url ? ` <a href="${esc(x.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Abrir ↗</a>` : ''}</div></div><div class="rank-val"><span class="down">${x.cm.unanswered}</span><small>de ${x.cm.comments_top} sin responder</small></div></div>`; }).join('')}</div></div>` : '';
  return `<div class="imp-grid">${cards}</div>${topTriple(ctx, cur)}${pendCard}
    <p class="small muted dnote">"Funcionó" = alcance al menos 30 % sobre la mediana de la misma cuenta en los 180 días anteriores; "por debajo" = 30 % o más bajo. Indica asociación, no causa. Respondido = la cuenta contestó al comentario dentro de la publicación.</p>`;
}

// Seguidores: cuántos hay hoy y cuánto crecieron en el periodo, por red y por cuenta, frente al periodo anterior.
function followersBlock(ctx, D) {
  const s = ctx.state, snaps = snapsByAccount(s);
  const row = (a) => { const sn = snaps.get(a.id) || []; const g = accountGrowth(sn, ctx.p), gp = accountGrowth(sn, ctx.prev);
    const nb = (x) => (isNum(x.start) && isNum(x.end) ? x.end - x.start : x.net);
    const today = sn.filter((z) => isNum(z.followers)).sort((x, y) => (x.date < y.date ? 1 : -1))[0];
    const first = sn.filter((z) => isNum(z.gained) || isNum(z.followers)).map((z) => z.date).sort()[0] || null;
    return { a, now: today?.followers ?? null, nowDate: today?.date ?? null, gained: g.gained, lost: g.lost, net: nb(g), prevNet: nb(gp), first }; };
  const rows = D.accs.map(row);
  if (!rows.some((r) => isNum(r.now))) return '';
  const byP = Object.keys(PLATFORMS).map((pk) => { const rs = rows.filter((r) => r.a.platform === pk); if (!rs.length) return null;
    return { pk, n: rs.length, now: sum(rs, (r) => r.now), gained: sum(rs, (r) => r.gained), lost: sum(rs, (r) => r.lost), net: sum(rs, (r) => r.net), prevNet: sum(rs, (r) => r.prevNet), first: rs.map((r) => r.first).filter(Boolean).sort()[0] }; }).filter(Boolean);
  const sg = (v) => (isNum(v) ? `<span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${fmt(v, 'int')}</span>` : '<span class="muted">—</span>');
  const cmp = (v, pv) => (isNum(v) && isNum(pv) ? (v - pv === 0 ? '<small class="muted">igual que antes</small>' : `<small class="${v - pv >= 0 ? 'up' : 'down'}">${v - pv >= 0 ? '▲' : '▼'} ${fmt(Math.abs(v - pv), 'int')} vs periodo anterior (${pv >= 0 ? '+' : ''}${fmt(pv, 'int')})</small>`) : '<small class="muted">sin dato del periodo anterior</small>');
  const fmtD = (d) => (d ? `${+d.slice(8)} ${MES[+d.slice(5, 7) - 1]}` : '');
  const cards = byP.map((r) => `<div class="fol-card" style="--pc:${PLAT_COLOR[r.pk]}"><div class="fol-h">${platBadge(r.pk)} <span class="small muted">${r.n} ${r.n === 1 ? 'cuenta' : 'cuentas'}</span></div>
      <div class="fol-now"><b>${isNum(r.now) ? fmt(r.now, 'int') : '—'}</b><span>seguidores hoy</span></div>
      <div class="fol-net"><span>Crecimiento neto del periodo</span><b>${sg(r.net)}</b>${cmp(r.net, r.prevNet)}</div>
      <div class="fol-gl"><span>Ganados <b class="up">${isNum(r.gained) ? (r.gained ? '+' + fmt(r.gained, 'int') : '0') : '—'}</b></span><span>Perdidos <b class="down">${isNum(r.lost) ? (r.lost ? '−' + fmt(r.lost, 'int') : '0') : '—'}</b></span></div>
      ${r.first ? `<small class="muted">Historial desde el ${fmtD(r.first)}${r.pk === 'instagram' ? ' (Meta entrega 29 días hacia atrás; desde hoy se acumula cada día)' : ''}</small>` : ''}</div>`).join('');
  const table = `<details class="dmore" open><summary><b>Por cuenta</b></summary><div class="table-wrap"><table class="dtable"><thead><tr><th>Cuenta</th><th class="r">Seguidores hoy</th><th class="r">Ganados</th><th class="r">Perdidos</th><th class="r">Neto del periodo</th><th class="r">Neto periodo anterior</th></tr></thead><tbody>
    ${rows.sort((x, y) => (y.now ?? -1) - (x.now ?? -1)).map((r) => `<tr data-dacc="${esc(r.a.id)}" role="button" tabindex="0"><td>${platBadge(r.a.platform)} <b>${esc(r.a.handle)}</b></td><td class="r">${isNum(r.now) ? fmt(r.now, 'int') : '—'}</td><td class="r up">${isNum(r.gained) ? (r.gained ? '+' + fmt(r.gained, 'int') : '0') : '—'}</td><td class="r down">${isNum(r.lost) ? (r.lost ? '−' + fmt(r.lost, 'int') : '0') : '—'}</td><td class="r"><b>${sg(r.net)}</b></td><td class="r">${sg(r.prevNet)}</td></tr>`).join('')}
  </tbody></table></div></details>`;
  const hasDaily = D.accs.some((a) => (snaps.get(a.id) || []).some((z) => z.date >= ctx.p.from && z.date <= ctx.p.to && (isNum(z.gained) || isNum(z.lost))));
  // Días en que más creció (ganados − perdidos) y qué se publicó ese día o el anterior en esas mismas cuentas.
  const dayNet = new Map();
  for (const a of D.accs) for (const z of snaps.get(a.id) || []) if (z.date >= ctx.p.from && z.date <= ctx.p.to && isNum(z.gained)) { const r = dayNet.get(z.date) || { d: z.date, net: 0, gained: 0, accs: new Set() }; r.gained += z.gained; r.net += z.gained - (z.lost || 0); if (z.gained > 0) r.accs.add(a.id); dayNet.set(z.date, r); }
  const peaks = [...dayNet.values()].filter((r) => r.gained > 0).sort((x, y) => y.gained - x.gained).slice(0, 5);
  const prevDay = (d) => new Date(Date.parse(d + 'T12:00:00') - 864e5).toISOString().slice(0, 10);
  const peakRows = peaks.map((r) => { const ps = D.cur.filter((x) => r.accs.has(x.account_id) && (x.published_at === r.d || x.published_at === prevDay(r.d))).sort((x, y) => (y.m.follows ?? -1) - (x.m.follows ?? -1) || (y.m.reach ?? -1) - (x.m.reach ?? -1)).slice(0, 3);
    return `<div class="pk-row"><div class="pk-d"><b>${DOWL[dowOf(r.d)]} ${fmtD(r.d)}</b><span class="up">+${fmt(r.gained, 'int')} ganados</span><small class="muted">neto ${r.net >= 0 ? '+' : ''}${fmt(r.net, 'int')}</small></div>
      <div class="pk-p">${ps.length ? ps.map((x) => `<div class="dpost" data-post="${esc(x.id)}" role="button" tabindex="0">${thumb(x)}<div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)} <span>${esc(s.accounts.find((a) => a.id === x.account_id)?.handle || '')}</span><span>· ${x.published_at === r.d ? 'ese día' : 'el día anterior'}</span></div></div><div class="rank-val">${isNum(x.m.follows) ? `<span class="up">+${fmt(x.m.follows, 'int')}</span><small>seguidores por este post</small>` : `<small>${isNum(x.m.reach) ? fmt(x.m.reach, 'int') + ' alcance' : ''}</small>`}</div></div>`).join('') : '<p class="small muted">No hubo publicaciones ese día ni el anterior en esas cuentas: el aumento vino de otra fuente (pauta, historias, menciones, búsqueda…).</p>'}</div></div>`; }).join('');
  const peaksCard = peaks.length ? `<h4 class="fol-sub">¿Cuándo crecieron y qué se publicó?</h4><div class="pk">${peakRows}</div><p class="small muted">"Seguidores por este post" lo mide Instagram para cada publicación. Coincidir en fecha no prueba que un post haya causado el aumento.</p>` : '';
  return `<div class="card dcard fol"><h3>Seguidores: cuántos hay y cuánto crecieron</h3><div class="fol-grid">${cards}</div>
    ${hasDaily ? `<h4 class="fol-sub">Ganados y perdidos por día</h4>${cv('dFolDay', 'sm')}` : ''}${peaksCard}${table}
    <p class="small muted dnote">Neto = seguidores al final − al inicio del periodo cuando hay ambas fotos; si no, ganados − perdidos. El periodo anterior tiene la misma duración. Un periodo sin historial muestra "—", no cero.</p></div>`;
}

function split(a, b, la, lb, ca, cb) {
  if (!isNum(a) || !isNum(b) || a + b <= 0) return '<p class="na-txt">No disponible</p>';
  const pa = (a / (a + b)) * 100;
  return `<div class="spl"><div class="spl-bar"><i style="width:${pa}%;background:${ca}"></i><i style="width:${100 - pa}%;background:${cb}"></i></div>
    <div class="spl-l"><div><span><i class="dot" style="background:${ca}"></i>${la}</span><b>${fmt(pa, 'int')} %</b><small>${fmt(a, 'int')}</small></div><div><span><i class="dot" style="background:${cb}"></i>${lb}</span><b>${fmt(100 - pa, 'int')} %</b><small>${fmt(b, 'int')}</small></div></div></div>`;
}
function evoTable(ms) {
  const rows = [['Publicaciones', 'n', 'int'], ['Alcance', 'reach', 'int'], ['Reproducciones', 'views', 'int'], ['Interacciones', 'inter', 'int'], ['Engagement', 'er', 'pct2'], ['Seguidores netos', 'net', 'int'], ['Visitas al perfil', 'visits', 'int']];
  const has = (mo) => mo.n > 0 || rows.some(([, k]) => k !== 'n' && isNum(mo[k]));
  const first = ms.findIndex(has);
  const m = (first < 0 ? ms : ms.slice(first)).slice().reverse();
  const f0 = first >= 0 ? ms[first] : null; const d0 = f0?.xs?.length ? f0.xs.reduce((a, x) => (x.published_at < a ? x.published_at : a), f0.to) : null;
  if (f0 && d0 && Number(d0.slice(8, 10)) > 3) f0.startsLate = Number(d0.slice(8, 10));
  const d = (v, pv) => (isNum(v) && isNum(pv) && pv ? ((v - pv) / Math.abs(pv)) * 100 : null);
  return `<div class="card dcard"><div class="table-wrap"><table class="dtable devo"><thead><tr><th>Mes</th>${rows.map((r) => `<th class="r">${r[0]}</th>`).join('')}</tr></thead><tbody>
    ${m.map((mo, i) => { const pm = m[i + 1]; return `<tr><td><b>${mo.label}</b>${mo.partial ? `<div class="small muted">parcial, al día ${mo.partial}</div>` : ''}${mo.startsLate ? `<div class="small muted">incompleto: datos desde el día ${mo.startsLate}</div>` : ''}</td>${rows.map(([, k, kind]) => { const v = mo[k], dd = pm && !mo.partial && !pm.startsLate ? d(v, pm[k]) : null; return `<td class="r">${isNum(v) ? fmt(v, kind) : '—'}${isNum(dd) ? `<small class="${dd >= 0 ? 'up' : 'down'}">${dd >= 0 ? '▲' : '▼'}${fmt(Math.abs(dd), 'int')} %</small>` : ''}</td>`; }).join('')}</tr>`; }).join('')}
  </tbody></table></div></div>`;
}

export const dashboardView = {
  render(ctx) {
    const L = ctx.local; L.dPlat ??= 'all'; L.dTab ??= 'global'; L.dUnits ??= []; L.dAcc ??= null; L.dCr ??= null;
    L.dUnits = L.dUnits.filter((id) => ctx.state.units.some((u) => u.id === id) && ctx.state.accounts.some((a) => a.unit_id === id && (ctx.state.posts.some((x) => x.account_id === a.id) || ctx.state.account_snapshots.some((x) => x.account_id === a.id))));
    if (!ctx.state.posts.length && !ctx.state.account_snapshots.length) return `<div class="page-head"><div><h1>Dashboard</h1></div></div><div class="card empty"><h3>Aún no hay datos</h3><p>Cargue datos desde Actualizar datos.</p><a class="btn primary" href="#actualizar">Cargar datos</a></div>`;
    const D = compute(ctx); const { s, cur, prev, fc, fp, ms } = D; DRILL_POSTS = cur; DRILL_PERIOD = `${fmtDate(ctx.p.from)} – ${fmtDate(ctx.p.to)}`;
    if (L.dAcc && !D.accs.length) { L.dAcc = null; return dashboardView.render(ctx); }
    const acc = L.dAcc ? D.accs[0] : null;
    const units = pickableUnits(ctx, D.all);
    const crOpts = store.user.role !== 'creador' ? s.creators.filter((c) => (s.creator_accounts || []).some((x) => x.creator_id === c.id)) : [];
    const sp = (k) => ms.map((m) => m[k]);
    const k = (xs) => ({ n: xs.length, reach: sum(xs, (x) => x.m.reach), views: sum(xs, (x) => x.m.views), inter: sum(xs, (x) => x.interactions), er: erOf(xs), shares: sum(xs, (x) => x.m.shares), saves: sum(xs, (x) => x.m.saves), comments: sum(xs, (x) => x.m.comments), watch: med(xs, (x) => x.m.avg_watch_s), clicks: sum(xs, (x) => x.m.clicks), leads: sum(xs, (x) => x.m.leads) });
    const c = k(cur), p = k(prev);

    // Tabla de cuentas (para bajar de nivel)
    const accRows = D.accs.map((a) => { const xs = cur.filter((x) => x.account_id === a.id); const g = D.gCur.find((r) => r.a.id === a.id);
      return { a, end: g?.end ?? null, net: isNum(g?.start) && isNum(g?.end) ? g.end - g.start : (g?.net ?? null), pct: isNum(g?.start) && g.start > 0 && isNum(g?.end) ? ((g.end - g.start) / g.start) * 100 : null, n: xs.length, reach: sum(xs, (x) => x.m.reach), er: erOf(xs), idx: med(xs, (x) => x.idx) }; })
      .sort((x, y) => (y.end ?? -1) - (x.end ?? -1));
    const accTable = acc ? '' : matrix(ctx, D, accRows) + `<details class="card dcard dmore"><summary><b>Tabla por cuenta</b> <span class="small muted">· ${accRows.length} cuentas</span></summary><div class="table-wrap"><table class="dtable"><thead><tr><th>Cuenta</th><th class="r">Seguidores</th><th class="r">Neto</th><th class="r">Crec.</th><th class="r">Publ.</th><th class="r">Alcance</th><th class="r">Engagement</th></tr></thead><tbody>
      ${accRows.map((r) => `<tr data-dacc="${esc(r.a.id)}" role="button" tabindex="0"><td>${platBadge(r.a.platform)} <b>${esc(r.a.handle)}</b><div class="small muted">${esc(unitShort(s, r.a))}</div></td><td class="r">${isNum(r.end) ? fmt(r.end, 'int') : '—'}</td><td class="r ${isNum(r.net) ? (r.net >= 0 ? 'up' : 'down') : ''}">${isNum(r.net) ? (r.net >= 0 ? '+' : '') + fmt(r.net, 'int') : '—'}</td><td class="r">${isNum(r.pct) ? fmt(r.pct, 'pct') : '—'}</td><td class="r">${r.n}</td><td class="r">${isNum(r.reach) ? fmt(r.reach, 'int') : '—'}</td><td class="r">${isNum(r.er) ? fmt(r.er, 'pct2') : '—'}</td></tr>`).join('')}
      </tbody></table></div></details>`;

    // Contenido
    const fmts = Object.keys(FORMATS).map((f) => { const xs = cur.filter((x) => x.format === f); return { f, n: xs.length, idx: med(xs, (x) => x.idx), reach: med(xs, (x) => x.m.reach), er: erOf(xs) }; }).filter((r) => r.n);
    const ranked = cur.filter((x) => isNum(x.idx) && x.perf !== 'reciente').sort((a, b) => b.idx - a.idx);
    const postList = (xs) => xs.length ? `<div class="dposts">${xs.map((x) => `<div class="dpost" data-post="${esc(x.id)}" role="button" tabindex="0">${thumb(x)}<div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)} <span>${esc(FORMATS[x.format] || '')}</span><span>· ${fmtDate(x.published_at)}</span></div></div><div class="rank-val"><span class="${x.idx >= 1 ? 'up' : 'down'}">${vsTxt(x.idx)}</span><small>${isNum(x.m.reach) ? fmt(x.m.reach, 'int') + ' de alcance' : ''}</small></div></div>`).join('')}</div>` : '<p class="muted small">Sin publicaciones con datos suficientes.</p>';

    // Embudo
    const fun = Object.keys(FUNNEL).map((st) => { const xs = cur.filter((x) => x.funnel_stage === st); return { st, n: xs.length, reach: med(xs, (x) => x.m.reach), shares: med(xs, (x) => x.m.shares), saves: med(xs, (x) => x.m.saves), clicks: sum(xs, (x) => x.m.clicks), leads: sum(xs, (x) => x.m.leads), er: erOf(xs) }; });
    const unl = cur.filter((x) => !x.funnel_stage).length;

    const A = audience(s, D.accs, D.gCur);
    const paidX = cur.filter((x) => isNum(x.m.reach_paid) && isNum(x.m.reach));
    const paidK = { n: paidX.length, paid: sum(paidX, (x) => x.m.reach_paid), org: sum(paidX, (x) => x.m.reach - x.m.reach_paid), vPaid: sum(paidX.filter((x) => isNum(x.m.views_paid)), (x) => x.m.views_paid), vOrg: sum(paidX.filter((x) => isNum(x.m.views_paid) && isNum(x.m.views)), (x) => x.m.views - x.m.views_paid) };
    const topics = [...new Set(cur.map((x) => x.topic).filter(Boolean))];
    const followTop = cur.filter((x) => isNum(x.m.follows) && x.m.follows > 0).sort((a, b) => b.m.follows - a.m.follows).slice(0, 5);
    const vids = cur.filter((x) => ['reel', 'video', 'tiktok'].includes(x.format)), vidsP = prev.filter((x) => ['reel', 'video', 'tiktok'].includes(x.format));
    const covA = (d) => (d.n ? `<span class="dcov" title="${d.n > 1 ? 'Promedio ponderado por seguidores' : ''}">${d.n} ${d.n === 1 ? 'cuenta' : 'cuentas'}</span>` : '');

    const audBody = `<div class="dgrid g2">${card(`Ciudades ${covA(A.city)}`, A.city.rows.length ? cv('dCity') : na('Conecte TikTok o, para Meta, importe el reporte de audiencia.'))}${card(`Edad ${covA(A.age)}`, A.age.rows.length ? cv('dAge') : na('TikTok no entrega edades por API.'))}</div>
        <div class="dgrid g2">${card(`¿A qué hora está conectada? ${covA(A.hour)}`, A.hour.rows.length ? cv('dHour', 'sm') : na('Importe "seguidores en línea" de Instagram. Mientras tanto vea el mejor horario por rendimiento en Insights.'))}${card(`¿Qué día está más activa? ${covA(A.day)}`, A.day.rows.length ? cv('dDay', 'sm') : na('Sin dato de actividad por día.'))}</div>
        <div class="dgrid g2">${card(`Género ${covA(A.gen)}`, A.gen.rows.length ? cv('dGen', 'sm') : na('No importado.'))}${card(`Países ${covA(A.country)}`, A.country.rows.length ? cv('dCty', 'sm') : na('No importado.'))}</div>`;
    const scope = `${L.dUnits.length ? L.dUnits.map((id) => unitName(s.units.find((u) => u.id === id))).join(' + ') : store.user.role === 'creador' ? 'Todas sus cuentas' : 'Toda la UTE'}`;
    const viewing = `${acc ? acc.handle : scope} · ${acc ? PLATFORMS[acc.platform] : L.dPlat === 'all' ? 'todas las plataformas' : PLATFORMS[L.dPlat]}${L.dCr ? ` · ${s.creators.find((x) => x.id === L.dCr)?.name || ''}` : ''}`;
    const shell = (body) => {
      return `<div class="page-head"><div><h1>${store.user.role === 'creador' ? 'Mi dashboard' : 'Dashboard'}</h1></div></div>
      <details class="dfil card" id="dFil" ${L.dFilOpen ? 'open' : ''}><summary><span>Viendo <b>${esc(viewing)}</b></span><i>${L.dFilOpen ? 'Ocultar filtros' : 'Cambiar facultad, plataforma o creador'}</i></summary><div class="dpick">
        ${facultyPicker(ctx, units)}
        <div class="dpk"><label for="dPlat">Plataforma</label><select id="dPlat">${[['all', 'Todas las plataformas'], ...Object.entries(PLATFORMS)].map(([k2, l]) => `<option value="${k2}" ${L.dPlat === k2 ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        ${crOpts.length ? `<div class="dpk"><label for="dCr">Creador</label><select id="dCr"><option value="">Todos los creadores</option>${crOpts.map((c) => `<option value="${esc(c.id)}" ${L.dCr === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>` : ''}
      </div></details>
      ${L.dUnits.length || L.dPlat !== 'all' || L.dAcc || L.dCr ? `<div class="dback">${acc ? '<button class="btn sm" id="dAccX">← Volver a la facultad completa</button>' : ''}<button class="btn sm" id="dReset">${store.user.role === 'creador' ? 'Ver todas mis cuentas' : 'Ver toda la UTE'}</button></div>` : ''}
      <div class="dtabs-w">${tabBar(L.dTab)}<a href="#consulta" class="dcmp">Comparar dos cuentas o meses →</a></div>
      ${body}`;
    };
    const full = () => `
      <nav class="dnav">${SECTIONS.map(([id, l], i) => `<button data-dgo="${id}"><i>${i + 1}</i>${l}</button>`).join('')}</nav>

      <section class="dsec" id="dImp"><h2><i>1</i>Impacto por red</h2>${followersBlock(ctx, D)}${impactSection(ctx, cur, prev, D.accs)}</section>

      <section class="dsec" id="dCom"><h2><i>2</i>Crecimiento de comunidad</h2>
        <div class="dkpis k4">${tile('Seguidores al cierre', fc.end, fp.endCmp)}${tile('Ganados netos', fc.net, fp.netCmp)}${tile('Crecimiento', fc.pct, fp.pct, 'pct')}${tile('Visitas al perfil', fc.visits, fp.visits)}</div>
        <div class="dgrid g21">${card('Seguidores por red · 12 meses', ms.some((m) => isNum(m.fol)) ? cv('dFol') : na('Importe seguidores mensuales para ver la curva.'))}${card('Ganados netos por mes', ms.some((m) => isNum(m.net)) ? cv('dNet') : na('Se necesitan dos fotos de seguidores seguidas.'))}</div>
        <div class="dgrid g2">${card('¿A quién llega? Seguidores vs no seguidores', isNum(sum(D.sc, (z) => z.reach_followers)) ? `<div class="dsplit">${split(sum(D.sc, (z) => z.reach_followers), sum(D.sc, (z) => z.reach_non_followers), 'Seguidores', 'No seguidores', '#0F4495', '#E8561E')}</div>` : na('Importe "Alcance seguidores" y "Alcance no seguidores" en el archivo de seguidores. Facebook no lo entrega.'))}
          ${card('Clics y contacto', `<div class="dkpis k3">${tile('Clics al sitio web', sum(D.sc, (z) => z.website_clicks), sum(D.sp, (z) => z.website_clicks))}${tile('Botones de contacto', sum(D.sc, (z) => z.contact_clicks), sum(D.sp, (z) => z.contact_clicks))}${tile('Clics en publicaciones', c.clicks, p.clicks)}</div>`)}</div>
        ${accTable}
      </section>

      <section class="dsec" id="dEng"><h2><i>3</i>Alcance y engagement</h2>
        <div class="dgrid g21">${card('Alcance orgánico y pagado · 12 meses', ms.some((m) => isNum(m.paid)) ? cv('dPaid') : na('Importe "Alcance pagado" desde el Administrador de anuncios de Meta. Aplica a las cuentas con pauta (UTE oficial).'))}${card('Este periodo', paidK.n ? `<div class="dsplit">${split(paidK.org, paidK.paid, 'Orgánico', 'Pagado', '#2F7D5B', '#D97745')}</div><div class="dkpis k2" style="margin-top:10px">${tile('Reproducciones orgánicas', paidK.vOrg, null)}${tile('Reproducciones pagadas', paidK.vPaid, null)}</div>` : na('Sin dato de pauta en el periodo.'))}</div>
        <div class="dkpis k5">${tile('Engagement por alcance', c.er, p.er, 'pct2')}${tile('Comentarios', c.comments, p.comments)}${tile('Compartidos y envíos', c.shares, p.shares)}${tile('Guardados', c.saves, p.saves)}${tile('Segundos vistos por video', c.watch, p.watch, 'sec')}</div>
        <div class="dgrid g21">${card('Engagement e interacciones · 12 meses', cv('dEr'))}${card('De qué está hecho', isNum(c.inter) ? cv('dMix', 'sm') : na('Sin interacciones en el periodo.'))}</div>
        <div class="dgrid g2">${card('Engagement por red', cv('dErPlat', 'sm'))}${card('Engagement por formato', cv('dErFmt', 'sm'))}</div>
      </section>

      <section class="dsec" id="dCon"><h2><i>4</i>¿Qué contenido gusta más?</h2>
        <div class="dgrid g2">${card('¿Qué formato rinde más? ', fmts.length ? cv('dFmt', 'sm') : na('Sin publicaciones.'))}${card('Qué se publicó · 12 meses', cv('dProd', 'sm'))}</div>
        <div class="dgrid g2">${card('Lo que más funcionó', postList(ranked.slice(0, 5)))}${card('Lo que menos funcionó', postList(ranked.slice(-3).reverse()))}</div>
        <div class="dgrid g2">${card('¿Qué temática rinde más? ', topics.length ? cv('dTop', 'sm') : na('Agregue la columna "Tema" al importar o etiquete el tema.'))}${card('Las que más seguidores trajeron', followTop.length ? `<div class="dposts">${followTop.map((x) => `<div class="dpost" data-post="${esc(x.id)}" role="button" tabindex="0">${thumb(x)}<div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)} <span>${fmtDate(x.published_at)}</span></div></div><div class="rank-val"><span class="up">+${fmt(x.m.follows, 'int')}</span><small>seguidores</small></div></div>`).join('')}</div>` : na('Instagram lo entrega por publicación (API o columna "Nuevos seguidores"). Facebook y TikTok no.'))}</div>
        <div class="card dcard"><h3>Videos: cuánto se ven</h3>${vids.length ? `<div class="dkpis k4">${tile('Segundos vistos por video', med(vids, (x) => x.m.avg_watch_s), med(vidsP, (x) => x.m.avg_watch_s), 'sec')}${tile('% que lo vio completo', med(vids, (x) => x.m.completion_rate), med(vidsP, (x) => x.m.completion_rate), 'pct')}${tile('Retención (visto ÷ duración)', med(vids, (x) => (isNum(x.m.avg_watch_s) && x.duration_s ? (x.m.avg_watch_s / x.duration_s) * 100 : null)), med(vidsP, (x) => (isNum(x.m.avg_watch_s) && x.duration_s ? (x.m.avg_watch_s / x.duration_s) * 100 : null)), 'pct')}${tile('Horas vistas en total', isNum(sum(vids, (x) => x.m.total_watch_s)) ? sum(vids, (x) => x.m.total_watch_s) / 3600 : null, isNum(sum(vidsP, (x) => x.m.total_watch_s)) ? sum(vidsP, (x) => x.m.total_watch_s) / 3600 : null, 'dec')}</div>
          <div class="table-wrap" style="margin-top:10px"><table class="dtable"><thead><tr><th>Formato</th><th class="r">Videos</th><th class="r">Segundos vistos</th><th class="r">Retención</th><th class="r">% completo</th></tr></thead><tbody>${['reel', 'video', 'tiktok'].map((f) => { const xs = vids.filter((x) => x.format === f); if (!xs.length) return ''; const ret = med(xs, (x) => (isNum(x.m.avg_watch_s) && x.duration_s ? (x.m.avg_watch_s / x.duration_s) * 100 : null)); const cr = med(xs, (x) => x.m.completion_rate); const ws = med(xs, (x) => x.m.avg_watch_s); return `<tr><td><i class="dot" style="background:${FORMAT_COLOR[f]}"></i> ${FORMATS[f]}</td><td class="r">${xs.length}</td><td class="r">${isNum(ws) ? fmt(ws, 'sec') : '—'}</td><td class="r">${isNum(ret) ? fmt(ret, 'pct') : '—'}</td><td class="r">${isNum(cr) ? fmt(cr, 'pct') : '—'}</td></tr>`; }).join('')}</tbody></table></div>
` : na('Sin videos en el periodo.')}</div>
        ${card('¿Publicar más ayuda? Frecuencia y rendimiento · 12 meses', cv('dFreq', 'sm'))}
        <div class="card dcard"><h3>Formatos en números</h3><div class="table-wrap"><table class="dtable"><thead><tr><th>Formato</th><th class="r">Publicaciones</th><th class="r">Alcance por post</th><th class="r">vs su promedio</th><th class="r">Engagement</th></tr></thead><tbody>
          ${fmts.sort((a, b) => (b.idx ?? 0) - (a.idx ?? 0)).map((r) => `<tr><td><i class="dot" style="background:${FORMAT_COLOR[r.f]}"></i> ${esc(FORMATS[r.f])}</td><td class="r">${r.n}</td><td class="r">${isNum(r.reach) ? fmt(r.reach, 'int') : '—'}</td><td class="r"><b class="${isNum(r.idx) ? (r.idx >= 1 ? 'up' : 'down') : ''}">${vsTxt(r.idx)}</b></td><td class="r">${isNum(r.er) ? fmt(r.er, 'pct2') : '—'}</td></tr>`).join('')}
        </tbody></table></div></div>
      </section>

      <section class="dsec" id="dAud"><h2><i>5</i>Audiencia: dónde está y quién es</h2>
        ${[A.city, A.age, A.hour, A.day, A.gen, A.country].every((x) => !x?.rows?.length) ? '<div class="card dempty"><b>Todavía no hay datos de audiencia.</b> Descargue de Meta Business Suite › Estadísticas › Audiencia las ciudades, edades y género, cópielos en la plantilla "Audiencias" e impórtela. TikTok no entrega estos datos por cuenta.</div>' : audBody}
      </section>

      <section class="dsec" id="dFun"><h2><i>6</i>Embudo: para qué sirvió cada publicación</h2>
        ${unl ? `<p class="small muted dnote">${unl} de ${cur.length} publicaciones sin etapa. <a href="#etiquetar">Etiquetar →</a></p>` : ''}
        <div class="dfun">${fun.map((r) => `<div class="dfs" style="--c:${FUNNEL_COLOR[r.st]}"><span>${FUNNEL[r.st]}</span><b>${r.n}</b><small>publicaciones</small>
          <dl>${r.st === 'reconocimiento' ? `<dt>Alcance por post</dt><dd>${isNum(r.reach) ? fmt(r.reach, 'int') : '—'}</dd>` : r.st === 'consideracion' ? `<dt>Guardados por post</dt><dd>${isNum(r.saves) ? fmt(r.saves, 'int') : '—'}</dd><dt>Compartidos por post</dt><dd>${isNum(r.shares) ? fmt(r.shares, 'int') : '—'}</dd>` : r.st === 'conversion' ? `<dt>Clics</dt><dd>${isNum(r.clicks) ? fmt(r.clicks, 'int') : '—'}</dd><dt>Leads</dt><dd>${isNum(r.leads) ? fmt(r.leads, 'int') : '—'}</dd>` : `<dt>Engagement</dt><dd>${isNum(r.er) ? fmt(r.er, 'pct2') : '—'}</dd>`}</dl></div>`).join('')}</div>
        <div class="dgrid g2" style="margin-top:14px">${card('Conversión', `<div class="dkpis k2">${tile('Clics', c.clicks, p.clicks)}${tile('Leads', c.leads, p.leads)}</div>`)}${card('Ritmo', `<div class="dkpis k2">${tile('Publicaciones', c.n, p.n)}${tile('Cuentas activas', new Set(cur.map((x) => x.account_id)).size, new Set(prev.map((x) => x.account_id)).size)}</div>`)}</div>
      </section>
      <section class="dsec" id="dEvo"><h2><i>7</i>Evolución mensual</h2>${evoTable(ms)}</section>
      <section class="dsec" id="dPlan"><h2><i>8</i>Cumplimiento del plan de contenido</h2>${planDash(ctx) || '<p class="muted">Todavía no hay piezas planificadas. Cuando los creadores armen su plan en Planificación, aquí verá cuánto se cumplió y la comparación mes a mes.</p>'}</section>
      <p class="small muted">Engagement = interacciones ÷ alcance. "vs su promedio" compara el alcance con el de las publicaciones de la misma cuenta en los 180 días anteriores (mediana).</p>`;
    if (L.dTab === 'post') return shell(`<section class="dsec">${postsSection(ctx, cur)}</section>`);
    if (L.dTab === 'rank') return shell(cur.length ? `<section class="dsec"><h2>Ranking de publicaciones</h2>${topBoard(ctx, cur, true)}</section>${accountBoard(ctx, D)}` : '<div class="card muted">No hay publicaciones en este periodo.</div>');
    const who = acc ? `${acc.handle} (${PLATFORMS[acc.platform]})` : `${scope === 'Todas sus cuentas' ? 'El conjunto de sus cuentas' : scope}${L.dPlat === 'all' ? '' : ` en ${PLATFORMS[L.dPlat]}`}`;
    return shell(`${say(ctx, who, c, p)}
      <div class="dkpis dk4">${bigTile('Alcance', 'Cuentas que vieron cada publicación, sumadas. No son personas únicas.', c.reach, p.reach)}${bigTile('Reproducciones', 'Veces que se vio el contenido. Una persona puede contar varias veces.', c.views, p.views)}${bigTile('Interacciones', 'Me gusta, comentarios, compartidos y guardados.', c.inter, p.inter)}${bigTile('Engagement', 'Interacciones por cada 100 cuentas alcanzadas.', c.er, p.er, 'pct2')}
        ${bigTile('Seguidores', 'Total de seguidores de las cuentas al cierre del periodo.', fc.end, fp.endCmp)}${bigTile('Crecimiento neto', 'Seguidores ganados menos los perdidos.', fc.net, fp.netCmp, 'int', true)}${bigTile('Publicaciones', 'Piezas publicadas en el periodo.', c.n, p.n)}</div>
      ${acc ? '' : highlights(ctx, D)}
      ${acc ? '' : facultySection(ctx, D)}
      <div class="dfull"><button class="btn" id="dFull" aria-expanded="${!!L.dFull}">${L.dFull ? 'Ocultar el análisis completo' : 'Ver el análisis completo'}</button>${L.dFull ? '' : '<span class="small muted">Impacto por red, comunidad, engagement, contenido, audiencia, embudo, mes a mes y plan</span>'}</div>
      ${L.dFull ? full() : ''}`);
  },
  after(el, ctx) {
    const L = ctx.local;
    mountSparks(el); bindPostClicks(el, ctx); bindDrills(el, ctx, () => DRILL_POSTS, DRILL_PERIOD);
    el.querySelector('#dReset')?.addEventListener('click', () => { L.dUnits = []; L.dPlat = 'all'; L.dAcc = null; L.dCr = null; store.setMeta('dash_sel', null); ctx.rerender(); });
    el.querySelector('#dCr')?.addEventListener('change', (e) => { L.dCr = e.target.value || null; L.dAcc = null; ctx.rerender(); });
    el.querySelector('#dAccX')?.addEventListener('click', () => { L.dAcc = null; ctx.rerender(); });
    el.querySelectorAll('[data-dacc]').forEach((r) => { const go = () => { L.dAcc = r.dataset.dacc; L.dTab = 'global'; const uid = ctx.state.accounts.find((a) => a.id === r.dataset.dacc)?.unit_id; L.dUnits = uid ? [uid] : []; ctx.rerender(); window.scrollTo({ top: 0, behavior: 'smooth' }); }; r.addEventListener('click', go); r.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); });
    
    const keep = (focus) => { const y = scrollY; ctx.rerender(); scrollTo(0, y); document.querySelector(focus)?.focus({ preventScroll: true }); };
    el.querySelectorAll('[data-dtab]').forEach((b) => b.addEventListener('click', () => { L.dTab = b.dataset.dtab; keep(`[data-dtab="${L.dTab}"]`); }));
    el.querySelector('#dFull')?.addEventListener('click', () => { L.dFull = !L.dFull; keep('#dFull'); });
    el.querySelector('#dFil')?.addEventListener('toggle', (e) => { L.dFilOpen = e.target.open; e.target.querySelector('summary i').textContent = L.dFilOpen ? 'Ocultar filtros' : 'Cambiar facultad, plataforma o creador'; });
    el.querySelector('#dpFold')?.addEventListener('toggle', (e) => { L.dpOpen = e.target.open; });
    if (L.dTab === 'rank') bindTopBoard(el, ctx);
    const tog = (k, v) => { L[k] = L[k] === v ? (k === 'dpDay' ? null : 'all') : v; L.dpN = 24; ctx.rerender(); };
    el.querySelectorAll('[data-dpd]').forEach((b) => b.addEventListener('click', () => tog('dpDay', b.dataset.dpd)));
    el.querySelectorAll('[data-dpc]').forEach((b) => b.addEventListener('click', () => tog('dpCr', b.dataset.dpc)));
    el.querySelectorAll('[data-dpa]').forEach((b) => b.addEventListener('click', () => tog('dpAc', b.dataset.dpa)));
    el.querySelectorAll('[data-dpx]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.dpx; if (k === 'all' || k === 'day') L.dpDay = null; if (k === 'all' || k === 'cr') L.dpCr = 'all'; if (k === 'all' || k === 'ac') L.dpAc = 'all'; if (k === 'all' || k === 'fmt') L.dpFmt = 'all'; L.dpN = 24; ctx.rerender(); }));
    el.querySelectorAll('[data-dps]').forEach((b) => b.addEventListener('click', () => { L.dpSort = b.dataset.dps; L.dpN = 24; ctx.rerender(); }));
    el.querySelectorAll('[data-dpf]').forEach((b) => b.addEventListener('click', () => tog('dpFmt', b.dataset.dpf)));
    el.querySelector('#dpMore')?.addEventListener('click', () => { L.dpN += 24; ctx.rerender(); });
    el.querySelector('[data-toptab]')?.addEventListener('click', () => { L.rmode = 'top'; });
    el.querySelectorAll('[data-dgo]').forEach((b) => b.addEventListener('click', () => el.querySelector('#' + b.dataset.dgo)?.scrollIntoView({ behavior: 'smooth', block: 'start' })));

    const D = compute(ctx); bindFaculties(el, ctx, D, DRILL_PERIOD); const { cur, ms } = D; const lbl = ms.map((m) => m.label); const q = (id) => el.querySelector('#' + id);
    const plats = Object.keys(PLATFORMS).filter((pk) => ms.some((m) => isNum(m.fp[pk])));
    if (q('dFol')) lineChart(q('dFol'), lbl, plats.map((pk) => ({ label: PLATFORMS[pk], data: ms.map((m) => m.fp[pk] ?? null), color: PLAT_COLOR[pk] })), { area: true, stacked: true });
    if (q('dFolDay')) { const snaps = snapsByAccount(ctx.state); const days = []; for (let d = ctx.p.from; d <= ctx.p.to; d = new Date(Date.parse(d + 'T12:00:00') + 864e5).toISOString().slice(0, 10)) days.push(d);
      const tot = (k) => days.map((d) => { let v = null; for (const a of D.accs) { const z = (snaps.get(a.id) || []).find((x) => x.date === d); if (z && isNum(z[k])) v = (v ?? 0) + z[k]; } return v; });
      const gd = tot('gained'), ld = tot('lost');
      barChart(q('dFolDay'), days.map((d) => `${+d.slice(8)} ${MES[+d.slice(5, 7) - 1]}`), [{ label: 'Ganados', data: gd, color: '#2F7D5B' }, { label: 'Perdidos', data: ld.map((v) => (isNum(v) ? -v : null)), color: '#C2412D' }], { stacked: true }); }
    if (q('dNet')) barChart(q('dNet'), lbl, [{ label: 'Ganados netos', data: ms.map((m) => m.net), color: ms.map((m) => (isNum(m.net) && m.net < 0 ? '#C2412D' : '#2F7D5B')) }]);
    if (q('dEr')) lineChart(q('dEr'), lbl, [{ label: 'Engagement (%)', data: ms.map((m) => m.er), color: '#E8561E', kind: 'pct2', yAxisID: 'y' }, { label: 'Interacciones', data: ms.map((m) => m.inter), color: '#0F4495', kind: 'int', yAxisID: 'y2' }], { kind: 'pct', y2: 'int' });
    if (q('dMix')) { const parts = [['Me gusta', 'likes', '#0F4495'], ['Comentarios', 'comments', '#5B8DD6'], ['Compartidos', 'shares', '#E8561E'], ['Guardados', 'saves', '#2F7D5B']].map(([l, k2, col]) => [l, sum(cur, (x) => x.m[k2]), col]).filter((r) => isNum(r[1]) && r[1] > 0);
      doughnut(q('dMix'), parts.map((r) => r[0]), parts.map((r) => r[1]), parts.map((r) => r[2]), 'int'); }
    const erBy = (keys, keyFn, labels, colors) => { const rows = keys.map((k2) => [labels(k2), erOf(cur.filter((x) => keyFn(x) === k2)), colors(k2)]).filter((r) => isNum(r[1])); return rows; };
    if (q('dErPlat')) { const r = erBy(Object.keys(PLATFORMS), (x) => x.platform, (k2) => PLATFORMS[k2], (k2) => PLAT_COLOR[k2]); barChart(q('dErPlat'), r.map((x) => x[0]), [{ label: 'Engagement', data: r.map((x) => x[1]), color: r.map((x) => x[2]) }], { kind: 'pct', horizontal: true }); }
    if (q('dErFmt')) { const r = erBy(Object.keys(FORMATS), (x) => x.format, (k2) => FORMATS[k2], (k2) => FORMAT_COLOR[k2]).sort((a, b) => b[1] - a[1]); barChart(q('dErFmt'), r.map((x) => x[0]), [{ label: 'Engagement', data: r.map((x) => x[1]), color: r.map((x) => x[2]) }], { kind: 'pct', horizontal: true }); }
    if (q('dFmt')) { const r = Object.keys(FORMATS).map((f) => [f, med(cur.filter((x) => x.format === f), (x) => x.idx)]).filter((x) => isNum(x[1])).sort((a, b) => b[1] - a[1]); barChart(q('dFmt'), r.map((x) => FORMATS[x[0]]), [{ label: 'vs su promedio (%)', data: r.map((x) => (x[1] - 1) * 100), color: r.map((x) => FORMAT_COLOR[x[0]]) }], { kind: 'pct', horizontal: true }); }
    if (q('dProd')) { const fs = Object.keys(FORMATS).filter((f) => ms.some((m) => m.xs.some((x) => x.format === f))); barChart(q('dProd'), lbl, fs.map((f) => ({ label: FORMATS[f], data: ms.map((m) => m.xs.filter((x) => x.format === f).length), color: FORMAT_COLOR[f] })), { stacked: true }); }
    if (q('dPaid')) barChart(q('dPaid'), lbl, [{ label: 'Orgánico', data: ms.map((m) => m.organic), color: '#2F7D5B' }, { label: 'Pagado', data: ms.map((m) => m.paid), color: '#D97745' }], { stacked: true });
    if (q('dTop')) { const r = [...new Set(cur.map((x) => x.topic).filter(Boolean))].map((t) => [t, med(cur.filter((x) => x.topic === t), (x) => x.idx), cur.filter((x) => x.topic === t).length]).filter((x) => isNum(x[1])).sort((a, b) => b[1] - a[1]); barChart(q('dTop'), r.map((x) => `${x[0]} (${x[2]})`), [{ label: 'vs su promedio (%)', data: r.map((x) => (x[1] - 1) * 100), color: r.map((x) => (x[1] >= 1 ? '#2F7D5B' : '#E8561E')) }], { kind: 'pct', horizontal: true }); }
    if (q('dFreq')) barChart(q('dFreq'), lbl, [{ label: 'Publicaciones', data: ms.map((m) => m.n), color: '#5B8DD6', type: 'bar', yAxisID: 'y', order: 2 }, { label: 'Rendimiento vs su promedio (%)', data: ms.map((m) => (isNum(m.idxMed) ? (m.idxMed - 1) * 100 : null)), color: '#E8561E', borderColor: '#E8561E', type: 'line', yAxisID: 'y2', order: 1, tension: .35, pointRadius: 3, kind: 'pct' }], { y2: 'pct' });
    const A = audience(ctx.state, D.accs, D.gCur);
    if (q('dHour')) { const r = A.hour.rows.sort((a, b) => a.key.localeCompare(b.key)); const mx = Math.max(...r.map((x) => x.v)); barChart(q('dHour'), r.map((x) => `${+x.key}h`), [{ label: '% de actividad', data: r.map((x) => x.v), color: r.map((x) => (x.v >= mx * 0.85 ? '#E8561E' : '#5B8DD6')) }], { kind: 'pct' }); }
    if (q('dDay')) { const O = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']; const r = A.day.rows.sort((a, b) => O.indexOf(a.key) - O.indexOf(b.key)); const mx = Math.max(...r.map((x) => x.v)); barChart(q('dDay'), r.map((x) => x.key), [{ label: '% de actividad', data: r.map((x) => x.v), color: r.map((x) => (x.v >= mx * 0.98 ? '#E8561E' : '#5B8DD6')) }], { kind: 'pct' }); }
    if (q('dCity')) { const r = A.city.rows.sort((a, b) => b.v - a.v).slice(0, 10); barChart(q('dCity'), r.map((x) => x.key), [{ label: '% de seguidores', data: r.map((x) => x.v), color: '#0F4495' }], { kind: 'pct', horizontal: true }); }
    if (q('dAge')) { const r = A.age.rows.sort((a, b) => AGE_ORDER.indexOf(a.key) - AGE_ORDER.indexOf(b.key)); barChart(q('dAge'), r.map((x) => x.key), [{ label: '% de seguidores', data: r.map((x) => x.v), color: '#5B8DD6' }], { kind: 'pct' }); }
    if (q('dGen')) { const r = A.gen.rows.sort((a, b) => b.v - a.v); doughnut(q('dGen'), r.map((x) => x.key), r.map((x) => x.v), ['#D97745', '#0F4495', '#9A958E']); }
    if (q('dCty')) { const r = A.country.rows.sort((a, b) => b.v - a.v).slice(0, 6); barChart(q('dCty'), r.map((x) => x.key), [{ label: '% de seguidores', data: r.map((x) => x.v), color: SERIES[1] }], { kind: 'pct', horizontal: true }); }
  },
};

// ---------------- Resumen ejecutivo: solo cómo evolucionó ----------------
export const execSummary = {
  render(ctx) {
    if (!ctx.state.posts.length && !ctx.state.account_snapshots.length) return `<div class="page-head"><div><h1>Resumen ejecutivo</h1></div></div><div class="card empty"><h3>Aún no hay datos</h3><a class="btn primary" href="#actualizar">Cargar datos</a></div>`;
    const L = { dPlat: 'all', dUnits: [], dAcc: null };
    const D = compute({ ...ctx, local: L }); const { cur, prev, fc, fp, ms, s } = D; DRILL_POSTS = cur; DRILL_PERIOD = `${fmtDate(ctx.p.from)} – ${fmtDate(ctx.p.to)}`;
    const sp = (k) => ms.map((m) => m[k]);
    const er = (xs) => { const ok = xs.filter((x) => isNum(x.interactions) && isNum(x.m.reach) && x.m.reach > 0); const r = sum(ok, (x) => x.m.reach); return r ? (sum(ok, (x) => x.interactions) / r) * 100 : null; };
    const units = s.units.filter((u) => u.type === 'institucional' || u.type === 'facultad' || s.accounts.some((a) => a.unit_id === u.id)).map((u) => {
      const ids = new Set(s.accounts.filter((a) => a.unit_id === u.id).map((a) => a.id));
      const g = D.gCur.filter((r) => ids.has(r.a.id)); const both = g.filter((r) => isNum(r.start) && isNum(r.end));
      const st = sum(both, (r) => r.start), en = sum(both, (r) => r.end);
      const xs = cur.filter((x) => ids.has(x.account_id)), px = prev.filter((x) => ids.has(x.account_id));
      return { u, fol: sum(g, (r) => r.end), pct: isNum(st) && st ? ((en - st) / st) * 100 : null, n: xs.length, reach: sum(xs, (x) => x.m.reach), preach: xs.length >= 3 && px.length >= 3 ? sum(px, (x) => x.m.reach) : null, er: er(xs) };
    }).filter((r) => isNum(r.fol) || r.n).sort((a, b) => (b.fol ?? 0) - (a.fol ?? 0));
    const chg = (v, pv) => { const d = dl(v, pv); return isNum(d) ? `<span class="pill-d ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d), 'dec')} %</span>` : ''; };
    return `<div class="page-head"><div><h1>Resumen ejecutivo</h1></div></div>
      <div class="dkpis k4 exk">${tile('Seguidores', fc.end, fp.endCmp, 'int', sp('fol'))}${tile('Seguidores ganados', fc.net, fp.netCmp, 'int', sp('net'), '#2F7D5B')}${tile('Alcance', sum(cur, (x) => x.m.reach), sum(prev, (x) => x.m.reach), 'int', sp('reach'))}${tile('Engagement', er(cur), er(prev), 'pct2', sp('er'), '#E8561E')}</div>
      <div class="dkpis k4 exk" style="margin-top:14px">${tile('Reproducciones', sum(cur, (x) => x.m.views), sum(prev, (x) => x.m.views), 'int', sp('views'), '#8E5BB5')}${tile('Interacciones', sum(cur, (x) => x.interactions), sum(prev, (x) => x.interactions), 'int', sp('inter'), '#E8561E')}${tile('Publicaciones', cur.length, prev.length, 'int', sp('n'), '#5B8DD6')}${tile('Visitas al perfil', fc.visits, fp.visits, 'int', sp('visits'))}</div>
      <section class="dsec"><h2>Cómo evolucionó · 12 meses</h2>
        <div class="dgrid g2">${[['xFol', 'Seguidores'], ['xReach', 'Alcance'], ['xInter', 'Interacciones'], ['xEr', 'Engagement']].map(([id, t]) => `<div class="card dcard"><h3>${t}</h3><div class="chart sm"><canvas id="${id}"></canvas></div></div>`).join('')}</div>
      </section>
      <section class="dsec"><h2>Por facultad y sede</h2><div class="card dcard"><div class="table-wrap"><table class="dtable"><thead><tr><th>Facultad o sede</th><th class="r">Seguidores</th><th class="r">Crecimiento</th><th class="r">Publicaciones</th><th class="r">Alcance</th><th class="r">Engagement</th></tr></thead><tbody>
        ${units.map((r) => `<tr><td><b>${esc(r.u.name.replace(' (DEMO)', '').replace('Institucional UTE', 'UTE oficial'))}</b></td><td class="r">${isNum(r.fol) ? fmt(r.fol, 'int') : '—'}</td><td class="r">${isNum(r.pct) ? `<span class="pill-d ${r.pct >= 0 ? 'up' : 'down'}">${r.pct >= 0 ? '▲' : '▼'} ${fmt(Math.abs(r.pct), 'dec')} %</span>` : '—'}</td><td class="r">${r.n}</td><td class="r">${isNum(r.reach) ? fmt(r.reach, 'int') : '—'} ${isNum(r.preach) ? chg(r.reach, r.preach) : '<small class="muted" title="Menos de 3 publicaciones: el cambio no es confiable">pocas publ.</small>'}</td><td class="r">${isNum(r.er) ? fmt(r.er, 'pct2') : '—'}</td></tr>`).join('')}
      </tbody></table></div></div></section>
      <section class="dsec"><h2>Mes a mes</h2>${evoTable(ms)}</section>`;
  },
  after(el, ctx) {
    mountSparks(el); bindDrills(el, ctx, () => DRILL_POSTS, DRILL_PERIOD);
    const D = compute({ ...ctx, local: { dPlat: 'all', dUnits: [], dAcc: null } }); const { ms } = D; const lbl = ms.map((m) => m.label); const q = (id) => el.querySelector('#' + id);
    const plats = Object.keys(PLATFORMS).filter((pk) => ms.some((m) => isNum(m.fp[pk])));
    if (q('xFol')) lineChart(q('xFol'), lbl, plats.map((pk) => ({ label: PLATFORMS[pk], data: ms.map((m) => m.fp[pk] ?? null), color: PLAT_COLOR[pk] })));
    if (q('xReach')) lineChart(q('xReach'), lbl, [{ label: 'Alcance', data: ms.map((m) => m.reach), color: '#0F4495' }], { area: true });
    if (q('xInter')) lineChart(q('xInter'), lbl, [{ label: 'Interacciones', data: ms.map((m) => m.inter), color: '#E8561E' }], { area: true });
    if (q('xEr')) lineChart(q('xEr'), lbl, [{ label: 'Engagement', data: ms.map((m) => m.er), color: '#2F7D5B', kind: 'pct2' }], { kind: 'pct' });
  },
};
