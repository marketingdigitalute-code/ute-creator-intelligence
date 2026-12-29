// "Consulta rápida": un mes + una cuenta (y, si se quiere, otra para comparar) → la respuesta en una sola pantalla.
// Responde qué se publicó, qué funcionó mejor, cuánto acumuló y quién va primero. Sin dato = se dice, no se rellena.
import { esc, fmt, fmtDate, isNum, platBadge, thumb, ICONS } from '../ui/components.js';
import { PLATFORMS, FORMATS } from '../core/analytics.js';
import { monthCounts, monthName, monthPeriod, MONTH_NAMES, accountsWithData, scopeAccounts, scopeName, Q_METRICS, rankPosts, rankAccounts, summarize, previousPeriod } from '../core/query.js';
import { pageHead, bindPostClicks, openLink } from './shared.js';
import { card as postCard } from './wall.js';

const cap = (t) => t[0].toUpperCase() + t.slice(1);
const vs = (v) => `${v >= 1 ? '+' : '−'}${fmt(Math.abs(v - 1) * 100, 'int')} %`;
const val = (v, k) => (!isNum(v) ? '—' : k === 'idx' ? vs(v) : fmt(v, 'int'));
const NA = '<span class="na">No disponible</span>';
const day = (d) => `${+d.slice(8)} ${MONTH_NAMES[+d.slice(5, 7) - 1].slice(0, 3)}`;
const isPartial = (p) => p.to.slice(8) !== String(new Date(+p.to.slice(0, 4), +p.to.slice(5, 7), 0).getDate());
const periodName = (p) => (isPartial(p) ? `${day(p.from)} – ${day(p.to)} ${p.to.slice(0, 4)}` : monthName(p.from));

/** Estado de la consulta: vive mientras la pestaña esté abierta, para ir y volver sin perderla. */
function state(ctx) {
  const q = ctx.local.ask ??= { ym: ctx.ref.slice(0, 7), a: 'all', b: '', m: 'reach', sort: 'best', n: 10 };
  const accs = accountsWithData(ctx.state);
  for (const k of ['a', 'b']) if (q[k] && q[k] !== 'prev' && !scopeAccounts(accs, q[k]).length) q[k] = k === 'a' ? 'all' : '';
  if (q.b === q.a) q.b = '';
  q.year ??= q.ym.slice(0, 4);
  return { q, accs };
}

function monthBar(ctx, q, accs) {
  const ids = new Set(scopeAccounts(accs, q.a).map((a) => a.id));
  const all = monthCounts(ctx.enriched), mine = monthCounts(ctx.enriched.filter((x) => ids.has(x.account_id)));
  const today = new Date().toISOString().slice(0, 7); const last = [ctx.ref.slice(0, 7), today].sort()[1];
  const years = [...all.keys(), last, q.ym].map((k) => k.slice(0, 4)); const y0 = years.reduce((a, b) => (a < b ? a : b)), y1 = years.reduce((a, b) => (a > b ? a : b));
  return `<div class="ask-m"><div class="ask-y"><button class="btn ghost sm" data-ay="-1" aria-label="Año anterior" ${q.year <= y0 ? 'disabled' : ''}>‹</button><b>${esc(q.year)}</b><button class="btn ghost sm" data-ay="1" aria-label="Año siguiente" ${q.year >= y1 ? 'disabled' : ''}>›</button></div>
    <div class="ask-ms" role="group" aria-label="Mes">${MONTH_NAMES.map((mn, i) => { const k = `${q.year}-${String(i + 1).padStart(2, '0')}`; const n = mine.get(k) || 0;
    return `<button data-am="${k}" class="${q.ym === k ? 'on' : ''} ${n ? '' : 'none'}" aria-pressed="${q.ym === k}" ${k > last ? 'disabled' : ''} title="${cap(mn)} ${q.year}: ${n ? `${n} publicaciones` : 'sin publicaciones cargadas'}"><b>${cap(mn.slice(0, 3))}</b><small>${n || '—'}</small></button>`; }).join('')}</div></div>`;
}

function scopeOptions(ctx, accs, sel, skip = '') {
  const s = ctx.state; const o = (v, l) => (v === skip ? '' : `<option value="${esc(v)}" ${sel === v ? 'selected' : ''}>${esc(l)}</option>`);
  const plats = Object.keys(PLATFORMS).filter((p) => accs.some((a) => a.platform === p));
  const units = s.units.filter((u) => accs.some((a) => a.unit_id === u.id));
  const g = (l, body) => (body ? `<optgroup label="${esc(l)}">${body}</optgroup>` : '');
  return (accs.length > 1 ? o('all', 'Toda la UTE') : '') + (plats.length > 1 ? g('Una red completa', plats.map((p) => o(`p:${p}`, `Todo ${PLATFORMS[p]}`)).join('')) : '')
    + plats.map((p) => g(`Cuentas de ${PLATFORMS[p]}`, accs.filter((a) => a.platform === p).sort((a, b) => a.handle.localeCompare(b.handle)).map((a) => o(`a:${a.id}`, `${PLATFORMS[p]} · ${a.handle}`)).join(''))).join('')
    + (units.length > 1 ? g('Facultad o sede (suma sus redes)', units.map((u) => o(`u:${u.id}`, scopeName(s, `u:${u.id}`))).join('')) : '');
}

const metricTabs = (q) => `<div class="ask-tabs" role="group" aria-label="Medir por">${Object.entries(Q_METRICS).map(([k, m]) => `<button class="qchip ${q.m === k ? 'on' : ''}" data-aq="${k}" aria-pressed="${q.m === k}">${esc(m.label)}</button>`).join('')}</div>`;
const hint = (q) => (q.m === 'idx' ? 'Alcance de cada publicación frente al alcance típico de su propia cuenta: sirve para comparar cuentas grandes y pequeñas. Las de menos de 7 días aún no se evalúan.' : q.m === 'saves' ? 'Facebook no entrega guardados.' : '');

const tile = (l, v, kind = 'int', sub = '') => `<div class="dt"><span>${l}</span><b>${isNum(v) ? fmt(v, kind) : NA}</b>${sub ? `<small class="muted">${sub}</small>` : ''}</div>`;
// Los textos reales de Instagram ocupan varios párrafos: en la frase basta el comienzo.
const short = (t) => { const x = (t || '(sin texto)').replace(/\s+/g, ' ').trim(); return x.length > 80 ? `${x.slice(0, 80).replace(/\s+\S*$/, '')}…` : x; };
const signed = (v) => (isNum(v) ? `${v > 0 ? '+' : ''}${fmt(v, 'int')}` : null);

function totals(A) {
  const net = signed(A.fol.net);
  return `<div class="dkpis ask-k">${tile('Publicaciones', A.n)}${tile('Alcance acumulado', A.reach)}${tile('Reproducciones', A.views)}${tile('Interacciones', A.interactions)}${tile('Engagement', A.er, 'pct2')}
    <div class="dt"><span>Seguidores netos</span><b>${net ?? NA}</b><small class="muted">${A.fol.since ? `con historial desde el ${day(A.fol.since)}` : isNum(A.fol.end) ? `${fmt(A.fol.end, 'int')} al cierre` : ''}</small></div></div>`;
}

const row = (x, i, k, s) => `<div class="tp-row" data-post="${esc(x.id)}" role="button" tabindex="0"><span class="tp-i">${i + 1}</span>${thumb(x)}<div class="tp-t"><b>${esc(x.title || '(sin texto)')}</b><div class="rank-sub"><span>${esc(FORMATS[x.format] || '')}</span><span>· ${fmtDate(x.published_at)}</span></div></div><div class="tp-v"><b>${val(Q_METRICS[k].get(x), k)}</b></div>${openLink(x)}</div>`;

function answer(q, name, A, best) {
  const m = Q_METRICS[q.m]; const v = best && m.get(best);
  return `<p class="ask-say">En <b>${esc(monthName(q.ym))}</b>, <b>${esc(name)}</b> hizo <b>${A.n}</b> ${A.n === 1 ? 'publicación' : 'publicaciones'}${isNum(A.reach) ? ` y acumuló <b>${fmt(A.reach, 'int')}</b> de alcance` : ''}. ${isNum(v) ? `La mejor ${q.m === 'idx' ? 'frente al promedio de su cuenta' : `por ${esc(m.label.toLowerCase())}`} fue <button class="ask-lk" data-post="${esc(best.id)}">${esc(short(best.title))}</button> con <b>${val(v, q.m)}</b>.` : `${q.m === 'idx' ? 'Ninguna se puede comparar todavía con el promedio de su cuenta.' : `Ninguna tiene dato de ${esc(m.label.toLowerCase())}.`}`}</p>`;
}

function single(ctx, q, name, A) {
  const s = ctx.state, get = Q_METRICS[q.m].get; const ranked = rankPosts(A.posts, q.m); const withV = ranked.filter((x) => isNum(get(x)));
  const list = q.sort === 'best' ? ranked : [...A.posts].sort((a, b) => (b.published_at + (b.published_time || '')).localeCompare(a.published_at + (a.published_time || '')));
  const cols = ['reach', 'interactions', 'views', 'saves', 'shares', 'comments'].filter((k) => k !== q.m).slice(0, 4);
  return `${answer(q, name, A, withV[0])}
    <h2 class="ask-h">Cuánto acumuló</h2>${totals(A)}
    <h2 class="ask-h" id="askBest">Qué funcionó mejor</h2>${metricTabs(q)}${hint(q) ? `<p class="small muted keep ask-n">${hint(q)}</p>` : ''}
    ${withV.length ? `<div class="ask-top">${withV.slice(0, 3).map((x, i) => `<div><div class="ask-pos"><i>${i + 1}</i><b>${val(get(x), q.m)}</b><span>${esc(Q_METRICS[q.m].label.toLowerCase())}</span></div>${postCard(x, s, true)}</div>`).join('')}</div>` : `<div class="card muted">Ninguna publicación de este mes tiene este dato.</div>`}
    <div class="row between ask-hr"><h2 class="ask-h" id="askList">Qué se publicó (${A.n})</h2><div class="seg"><button data-as="best" class="${q.sort === 'best' ? 'on' : ''}">Mejor primero</button><button data-as="date" class="${q.sort === 'date' ? 'on' : ''}">Por fecha</button></div></div>
    <div class="card"><div class="table-wrap"><table class="ctab tp-table ask-t"><thead><tr><th>#</th><th></th><th>Publicación</th><th class="r">${esc(Q_METRICS[q.m].label)}</th>${cols.map((k) => `<th class="r">${esc(Q_METRICS[k].label)}</th>`).join('')}<th></th></tr></thead><tbody>
      ${list.slice(0, q.n).map((x, i) => `<tr><td class="muted">${i + 1}</td><td class="cth" data-post="${esc(x.id)}">${thumb(x)}</td><td class="ctt" data-post="${esc(x.id)}" role="button" tabindex="0"><b>${esc(x.title || '(sin texto)')}</b><div class="rank-sub">${platBadge(x.platform)} <span>${esc(s.accounts.find((a) => a.id === x.account_id)?.handle || '')}</span><span>· ${esc(FORMATS[x.format] || '')}</span><span>· ${fmtDate(x.published_at)}</span>${x.perf === 'reciente' ? '<span>· aún sumando</span>' : ''}</div></td><td class="r"><b class="tp-big">${val(get(x), q.m)}</b></td>${cols.map((k) => `<td class="r">${val(Q_METRICS[k].get(x), k)}</td>`).join('')}<td>${openLink(x)}</td></tr>`).join('')}
    </tbody></table></div>${list.length > q.n ? `<div class="ask-more"><button class="btn" id="askMore">Ver las ${list.length} publicaciones</button></div>` : ''}</div>`;
}

const ROWS = [
  ['Publicaciones', (r) => r.n, 'int', false], ['Alcance acumulado', (r) => r.reach, 'int', true], ['Alcance típico por publicación', (r) => r.reach_med, 'int', true],
  ['Reproducciones', (r) => r.views, 'int', true], ['Interacciones', (r) => r.interactions, 'int', true], ['Engagement', (r) => r.er, 'pct2', true],
  ['Comentarios', (r) => r.comments, 'int', true], ['Compartidos', (r) => r.shares, 'int', true], ['Guardados', (r) => r.saves, 'int', true],
  ['Seguidores ganados (neto)', (r) => r.fol.net, 'int', true], ['Seguidores al cierre', (r) => r.fol.end, 'int', false],
];
// Diferencia de la primera frente a la segunda; solo si ambas cifras son positivas (con negativos o cero el porcentaje engaña).
const rel = (a, b) => (isNum(a) && isNum(b) && a >= 0 && b > 0 ? (a / b - 1) * 100 : null);
const ratio = (a, b) => (isNum(a) && isNum(b) && Math.min(a, b) > 0 ? (Math.max(a, b) / Math.min(a, b) - 1) * 100 : null);

function versus(ctx, q, na, nb, A, B) {
  const s = ctx.state; const lead = (get) => { const a = get(A), b = get(B); return isNum(a) && isNum(b) && a !== b ? (a > b ? 0 : 1) : null; };
  const names = [na, nb], S = [A, B]; const w = lead((r) => r.reach), wm = lead((r) => r.reach_med);
  const both = A.n && B.n; const g = w === null ? null : ratio(A.reach, B.reach);
  const say = !both ? `<b>${esc(names[A.n ? 1 : 0])}</b> no tiene publicaciones en el periodo: no hay con qué comparar.`
    : w === null ? 'No hay diferencia de alcance que comparar.'
      : `<b>${esc(names[w])}</b> acumuló más alcance: <b>${fmt(S[w].reach, 'int')}</b> frente a <b>${fmt(S[1 - w].reach, 'int')}</b>${isNum(g) ? ` (+${fmt(g, 'int')} %)` : ''}. ${wm === null ? '' : wm === w ? 'También rinde más por publicación.' : `Pero por publicación rinde más <b>${esc(names[wm])}</b>: la diferencia total viene de publicar más o de pocas piezas muy vistas.`}`;
  const nets = (r) => [...new Set(r.accs.map((a) => a.platform))].sort().join();
  const cell = (r, get, kind, win) => { const v = get(r); return `<td class="r ${win ? 'ask-w' : ''}">${isNum(v) ? fmt(v, kind) : NA}</td>`; };
  const col = (i) => { const xs = rankPosts(S[i].posts, q.m).filter((x) => isNum(Q_METRICS[q.m].get(x))).slice(0, 5); return `<div class="card ask-c${i}"><h3>${esc(names[i])}</h3>${xs.map((x, j) => row(x, j, q.m, s)).join('') || '<p class="small muted keep">Sin publicaciones con este dato.</p>'}</div>`; };
  const since = S.map((r, i) => (r.fol.since ? `${names[i]}: seguidores con historial desde el ${day(r.fol.since)}` : '')).filter(Boolean).join(' · ');
  return `<p class="ask-say">${say}</p>
    ${nets(A) !== nets(B) ? '<p class="cmp-warn">Está comparando redes distintas y cada una mide a su manera (Facebook, por ejemplo, no entrega guardados). Lo más justo es comparar cuentas de la misma red.</p>' : ''}
    ${both && Math.min(A.n, B.n) < 3 ? '<p class="cmp-warn">Una de las dos tiene menos de 3 publicaciones en el periodo: el resultado por publicación puede cambiar mucho con una sola pieza.</p>' : ''}
    <h2 class="ask-h">Cuánto acumuló cada una</h2>
    <div class="card"><div class="table-wrap"><table class="ctab ask-v"><thead><tr><th>Indicador</th><th class="r ask-h0">${esc(na)}</th><th class="r ask-h1">${esc(nb)}</th><th class="r">Primera vs segunda</th></tr></thead><tbody>
      ${ROWS.map(([l, get, kind, race]) => { const win = race ? lead(get) : null; const d = rel(get(A), get(B)); return `<tr><td>${l}</td>${cell(A, get, kind, win === 0)}${cell(B, get, kind, win === 1)}<td class="r">${!isNum(d) ? '—' : d === 0 ? 'Igual' : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d), 'int')} %`}</td></tr>`; }).join('')}
    </tbody></table></div>${since ? `<p class="small muted keep ask-n">${esc(since)}.</p>` : ''}</div>
    <h2 class="ask-h" id="askBest">Lo mejor de cada una</h2>${metricTabs(q)}${hint(q) ? `<p class="small muted keep ask-n">${hint(q)}</p>` : ''}
    <div class="ask-2">${col(0)}${col(1)}</div>`;
}

function accountRank(ctx, q, accs, P) {
  const rows = rankAccounts(ctx.state, ctx.enriched, accs, P, q.m); if (rows.length < 2) return '';
  const label = Q_METRICS[q.m].label; const one = q.a.startsWith('a:'); const has = (k) => q[k] !== '' && q[k].startsWith('a:');
  return `<h2 class="ask-h" id="askRank">Ranking de cuentas · ${esc(monthName(q.ym))}</h2>
    <div class="card"><div class="table-wrap"><table class="ctab ask-r"><thead><tr><th>#</th><th>Cuenta</th><th class="r">${esc(label)}${q.m === 'idx' ? ' (típico)' : ''}</th><th class="r">Publ.</th><th class="r">Alcance por publ.</th><th class="r">Engagement</th><th class="r">Seguidores netos</th><th></th></tr></thead><tbody>
    ${rows.map((r, i) => { const id = `a:${r.a.id}`; const me = has('a') && q.a === id, ot = has('b') && q.b === id;
    return `<tr class="${me || ot ? 'on' : ''}"><td class="muted">${i + 1}</td><td>${platBadge(r.a.platform)} <b>${esc(r.a.handle)}</b></td><td class="r"><b class="tp-big">${val(r.v, q.m)}</b></td><td class="r">${r.n}</td><td class="r">${val(r.reach_med)}</td><td class="r">${isNum(r.er) ? fmt(r.er, 'pct2') : '—'}</td><td class="r">${signed(r.net) ?? '—'}</td>
      <td class="r">${me ? '<span class="small muted">Elegida</span>' : ot ? '<span class="small muted">Comparada</span>' : `<button class="btn sm" data-a${one ? 'b' : 'a'}="${esc(id)}">${one ? 'Comparar' : 'Ver cuenta'}</button>`}</td></tr>`; }).join('')}
    </tbody></table></div></div>`;
}

export const askView = {
  render(ctx) {
    if (!ctx.enriched.length) return `${pageHead('Consulta rápida', '', ctx)}<div class="card empty"><h3>Aún no hay publicaciones</h3><p>Conecte las cuentas o importe un archivo para poder consultar.</p><a class="btn primary" href="#actualizar">Cargar datos</a></div>`;
    const { q, accs } = state(ctx); const P = monthPeriod(q.ym, ctx.ref);
    const A = summarize(ctx.state, ctx.enriched, scopeAccounts(accs, q.a), P); const name = scopeName(ctx.state, q.a);
    const noData = ctx.state.accounts.filter((a) => a.active !== false && !accs.includes(a));
    let body;
    if (q.b) {
      const prev = q.b === 'prev'; const PB = prev ? previousPeriod(P) : P;
      const B = summarize(ctx.state, ctx.enriched, scopeAccounts(accs, prev ? q.a : q.b), PB);
      body = A.n || B.n ? versus(ctx, q, prev ? cap(periodName(P)) : name, prev ? cap(periodName(PB)) : scopeName(ctx.state, q.b), A, B) : '';
    } else body = A.n ? single(ctx, q, name, A) : '';
    if (!body) {
      const ids = new Set(A.accs.map((a) => a.id)); const ks = [...monthCounts(ctx.enriched.filter((x) => ids.has(x.account_id))).keys()];
      body = `<div class="card empty"><h3>No hay publicaciones de ${esc(monthName(q.ym))} cargadas</h3><p>${ks.length ? `${esc(name)} tiene datos ${ks.length > 1 ? `entre ${esc(monthName(ks.at(-1)))} y ${esc(monthName(ks[0]))}` : `solo de ${esc(monthName(ks[0]))}`}. Eso no significa que ese mes no se haya publicado.` : `${esc(name)} todavía no tiene publicaciones cargadas.`}</p>
        <div class="row" style="justify-content:center">${ks.length ? `<button class="btn primary" data-am="${ks[0]}">Ver ${esc(monthName(ks[0]))}</button>` : ''}<a class="btn" href="#importacion">Importar ese mes</a></div></div>`;
    }
    return `${pageHead('Consulta rápida', '', ctx)}
      <div class="card ask-f">${monthBar(ctx, q, accs)}
        <div class="ask-s"><div class="dpk"><label for="askA">Cuenta</label><select id="askA">${scopeOptions(ctx, accs, q.a)}${noData.length ? `<optgroup label="Todavía sin datos">${noData.map((a) => `<option disabled>${esc(PLATFORMS[a.platform] || a.platform)} · ${esc(a.handle)}</option>`).join('')}</optgroup>` : ''}</select></div>
        <div class="dpk"><label for="askB">Comparar con</label><select id="askB"><option value="">Sin comparar</option><option value="prev" ${q.b === 'prev' ? 'selected' : ''}>Mes anterior</option>${scopeOptions(ctx, accs, q.b, q.a)}</select></div>
        ${q.b ? `${q.b === 'prev' ? '' : `<button class="btn" id="askSwap" title="Intercambiar">⇄</button>`}<button class="btn" id="askClr">Quitar comparación</button>` : ''}</div>
        ${isPartial(P) ? `<p class="small muted keep ask-n">Mes en curso: datos hasta el ${day(P.to)}. Las publicaciones recientes todavía suman alcance.</p>` : ''}</div>
      ${body}${accountRank(ctx, q, accs, P)}`;
  },
  after(el, ctx) {
    if (!ctx.enriched.length) return;
    const { q } = state(ctx);
    // Al cambiar un control se redibuja en el mismo lugar: ni salta la página ni se pierde el foco del teclado.
    const set = (patch, focus) => { Object.assign(q, patch); const y = scrollY; ctx.rerender(); scrollTo(0, y); if (focus) document.querySelector(focus)?.focus({ preventScroll: true }); };
    el.querySelector('#askA')?.addEventListener('change', (e) => set({ a: e.target.value, n: 10 }, '#askA'));
    el.querySelector('#askB')?.addEventListener('change', (e) => set({ b: e.target.value }, '#askB'));
    el.querySelector('#askClr')?.addEventListener('click', () => set({ b: '' }, '#askB'));
    el.querySelector('#askSwap')?.addEventListener('click', () => set({ a: q.b, b: q.a }, '#askSwap'));
    el.querySelector('#askMore')?.addEventListener('click', () => set({ n: 1e9 }));
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-am],[data-ay],[data-aq],[data-as],[data-aa],[data-ab]'); if (!b) return; const d = b.dataset;
      if (d.am) set({ ym: d.am, year: d.am.slice(0, 4), n: 10 }, `[data-am="${d.am}"]`);
      else if (d.ay) set({ year: String(+q.year + +d.ay) }, `[data-ay="${d.ay}"]`);
      else if (d.aq) set({ m: d.aq, n: 10 }, `[data-aq="${d.aq}"]`);
      else if (d.as) set({ sort: d.as }, `[data-as="${d.as}"]`);
      else { set(d.aa ? { a: d.aa, n: 10 } : { b: d.ab }); scrollTo({ top: 0, behavior: 'smooth' }); }
    });
    bindPostClicks(el, ctx);
    if (q.jump) { const t = el.querySelector(q.jump); q.jump = null; if (t) setTimeout(() => t.scrollIntoView({ block: 'start' }), 60); }
  },
};

// ---------- Preguntas en Inicio ----------
/** Dos cuentas para arrancar la comparación: las de más alcance del mes dentro de una misma red. */
function firstPair(ctx, accs, P) {
  const rows = rankAccounts(ctx.state, ctx.enriched, accs, P, 'reach');
  for (const r of rows) { const o = rows.find((x) => x !== r && x.a.platform === r.a.platform); if (o) return [`a:${r.a.id}`, `a:${o.a.id}`]; }
  return null;
}
export function mountQuestions(el, ctx) {
  if (!ctx.enriched.length) return;
  const accs = accountsWithData(ctx.state); const ym = monthCounts(ctx.enriched).keys().next().value; const mes = MONTH_NAMES[+ym.slice(5, 7) - 1];
  const pair = firstPair(ctx, accs, monthPeriod(ym, ctx.ref));
  const base = { ym, year: ym.slice(0, 4), a: 'all', b: '', m: 'reach', sort: 'best', n: 10, jump: null };
  const QS = [
    ['trophy', `¿Qué funcionó mejor en ${mes}?`, { jump: '#askBest' }], ['play', `¿Qué se publicó en ${mes}?`, { sort: 'date', jump: '#askList' }],
    accs.length > 1 && ['star', `¿Qué cuenta fue la mejor de ${mes}?`, { jump: '#askRank' }], pair && ['compare', 'Comparar dos cuentas', { a: pair[0], b: pair[1] }],
  ].filter(Boolean);
  const box = document.createElement('section'); box.className = 'ask-q'; box.setAttribute('aria-label', 'Consultas rápidas');
  box.innerHTML = `<b>¿Qué quiere saber?</b><div>${QS.map(([ic, l], i) => `<button class="btn" data-qi="${i}">${ICONS[ic] || ''}<span>${esc(l)}</span></button>`).join('')}<a href="#consulta">Otro mes o cuenta →</a></div>`;
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-qi]'); if (b) { ctx.local.ask = { ...base, ...QS[+b.dataset.qi][2] }; ctx.go('consulta'); } });
  (el.querySelector('.page-head') || el.firstElementChild)?.after(box);
}
