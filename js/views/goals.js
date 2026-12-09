// Metas / KPIs definidos por el equipo: indicador + alcance + valor objetivo, con avance del mes (o del año).
// Se guardan en este navegador (localStorage). Nunca se inventa un valor: si falta el dato se muestra "No disponible".
import { esc, fmt, isNum, modal, ICONS, toast, platBadge } from '../ui/components.js';
import { median, accountGrowth } from '../core/metrics.js';
import { filterPosts, PLATFORMS, FORMATS, snapsByAccount } from '../core/analytics.js';
import { lineChart, barChart } from '../ui/charts.js';

const LS = 'uteci.goals.v1';
const sumOf = (xs, f) => { const v = xs.map(f).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
// [etiqueta, formato, acumulativo (se mide el ritmo), cálculo]
export const GOAL_METRICS = {
  posts: ['Publicaciones', 'int', true, (ps) => ps.length],
  reach: ['Alcance de publicaciones', 'int', true, (ps) => sumOf(ps, (x) => x.m.reach)],
  views: ['Reproducciones', 'int', true, (ps) => sumOf(ps, (x) => x.m.views)],
  total_watch_s: ['Tiempo total visto', 'hours', true, (ps) => sumOf(ps, (x) => x.m.total_watch_s)],
  avg_watch_s: ['Segundos vistos (típico por video)', 'sec', false, (ps) => median(ps.map((x) => x.m.avg_watch_s).filter(isNum))],
  shares: ['Compartidos y envíos', 'int', true, (ps) => sumOf(ps, (x) => x.m.shares)],
  saves: ['Guardados', 'int', true, (ps) => sumOf(ps, (x) => x.m.saves)],
  comments: ['Comentarios', 'int', true, (ps) => sumOf(ps, (x) => x.m.comments)],
  interactions: ['Interacciones', 'int', true, (ps) => sumOf(ps, (x) => x.interactions)],
  er: ['Engagement por alcance', 'pct', false, (ps) => { const v = ps.filter((x) => isNum(x.interactions) && isNum(x.m.reach) && x.m.reach > 0); const r = v.reduce((a, x) => a + x.m.reach, 0); return r ? (v.reduce((a, x) => a + x.interactions, 0) / r) * 100 : null; }],
  idx: ['Impacto típico vs su cuenta', 'dec', false, (ps) => median(ps.map((x) => x.idx).filter(isNum))],
  hi_share: ['% de publicaciones sobre lo normal', 'pct', false, (ps) => { const v = ps.filter((x) => x.perf && x.perf !== 'reciente'); return v.length ? (v.filter((x) => x.perf === 'alto').length / v.length) * 100 : null; }],
  labeled: ['% de publicaciones etiquetadas', 'pct', false, (ps) => (ps.length ? (ps.filter((x) => x.creator_id && x.funnel_stage).length / ps.length) * 100 : null)],
  f_net: ['Seguidores netos ganados', 'int', true, null],
  f_pct: ['Crecimiento % de seguidores', 'pct', false, null],
  f_end: ['Seguidores totales', 'int', false, null],
};
const PERIODS = { mes: 'Mensual', anio: 'Anual (acumulado)' };
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const pad = (n) => String(n).padStart(2, '0');
export const loadGoals = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } };
const saveGoals = (g) => { try { localStorage.setItem(LS, JSON.stringify(g)); } catch { toast('Este navegador no permite guardar', 'err'); } };

function periodFor(g, ref, back = 0) {
  const y = +ref.slice(0, 4), m = +ref.slice(5, 7);
  if (g.period === 'anio') { const yy = y - back; return { from: `${yy}-01-01`, to: back ? `${yy}-12-31` : ref, total: [yy, 12] }; }
  const d = new Date(y, m - 1 - back, 1); const yy = d.getFullYear(), mm = d.getMonth() + 1; const last = new Date(yy, mm, 0).getDate();
  return { from: `${yy}-${pad(mm)}-01`, to: back ? `${yy}-${pad(mm)}-${pad(last)}` : ref };
}
export function goalValue(g, ctx, p) {
  const fn = GOAL_METRICS[g.metric]?.[3];
  if (fn) return fn(filterPosts(ctx.enriched, { platform: g.plat || 'all', unit: g.unit || 'all', creator: 'all', format: g.format || 'all', funnel: 'all' }, p));
  const snaps = snapsByAccount(ctx.state);
  const rows = ctx.state.accounts.filter((a) => (!g.plat || g.plat === 'all' || a.platform === g.plat) && (!g.unit || g.unit === 'all' || a.unit_id === g.unit)).map((a) => accountGrowth(snaps.get(a.id) || [], p));
  if (g.metric === 'f_net') return sumOf(rows, (r) => r.net);
  if (g.metric === 'f_end') return sumOf(rows, (r) => r.end);
  const both = rows.filter((r) => isNum(r.start) && isNum(r.end)); const st = both.reduce((a, r) => a + r.start, 0);
  return both.length && st ? ((both.reduce((a, r) => a + r.end, 0) - st) / st) * 100 : null;
}
function elapsedShare(g, ref) {
  const y = +ref.slice(0, 4), m = +ref.slice(5, 7), d = +ref.slice(8, 10);
  if (g.period === 'anio') { const start = Date.UTC(y, 0, 1), now = Date.UTC(y, m - 1, d); return Math.min(1, ((now - start) / 864e5 + 1) / 365); }
  return d / new Date(y, m, 0).getDate();
}
const scopeTxt = (g, s) => [g.plat && g.plat !== 'all' ? PLATFORMS[g.plat] : 'Todas las redes', g.unit && g.unit !== 'all' ? (s.units.find((u) => u.id === g.unit)?.name || '').replace(' (DEMO)', '') : '', g.format && g.format !== 'all' ? FORMATS[g.format] : ''].filter(Boolean).join(' · ');
const val = (v, kind) => (isNum(v) ? fmt(v, kind) : '<span class="na">No disponible</span>');

// Trayectoria del periodo: valor acumulado día a día (mes) o mes a mes (año). Aproximación: cada
// publicación cuenta con sus cifras más recientes desde el día en que se publicó.
function trajectory(g, ctx, p) {
  const pts = [];
  if (g.period === 'anio') {
    const y = +p.from.slice(0, 4); const last = +p.to.slice(5, 7);
    for (let m = 1; m <= last; m++) { const end = m === last ? p.to : `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`; pts.push({ d: end, label: MES[m - 1], v: goalValue(g, ctx, { from: p.from, to: end }) }); }
  } else {
    const y = +p.from.slice(0, 4), m = +p.from.slice(5, 7); const last = +p.to.slice(8, 10);
    for (let d = 1; d <= last; d++) { const day = `${y}-${pad(m)}-${pad(d)}`; pts.push({ d: day, label: String(d), v: goalValue(g, ctx, { from: p.from, to: day }) }); }
  }
  return pts;
}
const reachedOn = (pts, target) => pts.find((x) => isNum(x.v) && x.v >= target) || null;
const monthlyOnly = (g) => g.metric.startsWith('f_'); // seguidores: solo hay foto de cierre de mes
const daysIn = (p) => Math.round((Date.parse(p.to) - Date.parse(p.from)) / 864e5) + 1;
const fmtD = (s) => `${+s.slice(8, 10)} ${MES[+s.slice(5, 7) - 1]}`;

function ring(pct, cls) {
  const r = 34, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, pct || 0));
  return `<svg class="gring ${cls}" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" class="bg"/><circle cx="42" cy="42" r="${r}" class="fg" stroke-dasharray="${(c * v) / 100} ${c}" transform="rotate(-90 42 42)"/><text x="42" y="47" text-anchor="middle">${isNum(pct) ? Math.round(pct) + '%' : '—'}</text></svg>`;
}
function spark(pts, target, kind) {
  const vs = pts.map((x) => x.v).filter(isNum); if (vs.length < 2) return '';
  const max = Math.max(target, ...vs) * 1.05, W = 240, H = 46, n = pts.length - 1 || 1;
  const xy = pts.map((x, i) => (isNum(x.v) ? `${(i / n) * W},${H - (x.v / max) * H}` : null)).filter(Boolean).join(' ');
  const ty = H - (target / max) * H;
  return `<svg class="gspark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${ty}" y2="${ty}" class="tl"/><polyline points="${xy}" class="pl"/></svg>`;
}

function goalState(g, ctx) {
  const [label, kind, cumulative] = GOAL_METRICS[g.metric] || ['?', 'int', false];
  const p = periodFor(g, ctx.ref);
  const cur = goalValue(g, ctx, p); const prev = goalValue(g, ctx, periodFor(g, ctx.ref, 1));
  const pct = isNum(cur) && g.target > 0 ? (cur / g.target) * 100 : null;
  const share = elapsedShare(g, ctx.ref);
  const pts = trajectory(g, ctx, p);
  const hit = isNum(pct) && pct >= 100 ? reachedOn(pts, g.target) : null;
  let status = ['Sin datos', 'na'];
  if (isNum(pct)) {
    if (pct >= 100) status = ['Cumplida', 'ok'];
    else if (cumulative && share >= 1) status = pct >= 90 ? ['Casi', 'warn'] : ['No cumplida', 'bad'];
    else if (cumulative) status = pct >= share * 100 * 0.95 ? ['A buen ritmo', 'ok'] : pct >= share * 100 * 0.75 ? ['Un poco atrás', 'warn'] : ['Atrasada', 'bad'];
    else status = pct >= 90 ? ['Cerca', 'warn'] : ['Por debajo', 'bad'];
  }
  const total = g.period === 'anio' ? 365 : daysIn({ from: p.from, to: `${p.from.slice(0, 8)}${pad(new Date(+p.from.slice(0, 4), +p.from.slice(5, 7), 0).getDate())}` });
  const left = Math.max(0, Math.round(total * (1 - share)));
  const shouldBe = cumulative && share < 1 ? g.target * share : null;
  const proj = cumulative && isNum(cur) && share > 0 && share < 1 ? cur / share : null;
  const perDay = cumulative && isNum(cur) && cur < g.target && left > 0 ? (g.target - cur) / left : null;
  return { label, kind, cumulative, p, cur, prev, pct, share, pts, hit, status, left, shouldBe, proj, perDay };
}

export function renderGoals(ctx) {
  const goals = loadGoals();
  const cards = goals.map((g, i) => {
    const S = goalState(g, ctx); const { kind } = S;
    const facts = [];
    if (S.hit) facts.push(monthlyOnly(g) ? '<li class="up"><b>✓ Lograda</b> · según el dato de cierre de mes</li>' : `<li class="up"><b>✓ Lograda el ${fmtD(S.hit.d)}</b> · en ${daysIn({ from: S.p.from, to: S.hit.d })} días</li>`);
    else if (S.cumulative && isNum(S.shouldBe)) facts.push(`<li><span>Hoy debería ir</span><b>${fmt(S.shouldBe, kind)}</b></li>`);
    if (!S.hit && isNum(S.proj)) facts.push(`<li><span>Proyección al cierre</span><b class="${S.proj >= g.target ? 'up' : 'down'}">${fmt(S.proj, kind)}</b></li>`);
    if (!S.hit && isNum(S.perDay)) facts.push(`<li><span>Falta</span><b>${fmt(g.target - S.cur, kind)}</b><small>≈ ${fmt(S.perDay, kind === 'int' ? 'dec' : kind)} por día · ${S.left} días</small></li>`);
    if (isNum(S.prev)) facts.push(`<li><span>Periodo anterior</span><b>${fmt(S.prev, kind)}</b>${S.prev >= g.target ? '<small class="up">✓ cumplida</small>' : '<small class="down">✗</small>'}</li>`);
    return `<div class="card goal g-${S.status[1]}">
      <div class="row between"><b class="goal-name">${esc(g.name || S.label)}</b><div class="row"><span class="gstat ${S.status[1]}">${S.status[0]}</span><button class="btn ghost sm" data-gedit="${i}" aria-label="Editar">✎</button></div></div>
      <div class="small muted">${esc(scopeTxt(g, ctx.state))} · ${PERIODS[g.period] || 'Mensual'}</div>
      <div class="gmain">${ring(S.pct, S.status[1])}<div><div class="goal-val"><span class="cur">${val(S.cur, kind)}</span></div><div class="tgt">de <b>${fmt(g.target, kind)}</b></div>
        ${S.cumulative && S.share < 1 ? `<div class="small muted">${Math.round(S.share * 100)} % del periodo transcurrido</div>` : ''}</div></div>
      ${spark(S.pts, g.target, kind)}
      <ul class="gfacts">${facts.join('')}</ul>
      <button class="btn sm gmore" data-gdetail="${i}">Ver detalle</button>
    </div>`;
  }).join('');
  return `<section class="goals"><div class="dir-head"><h2>Periodo actual</h2><button class="btn sm primary" id="gAdd">${ICONS.flag}<span>Fijar meta</span></button></div>
    ${goals.length ? `<div class="goal-grid">${cards}</div>` : '<div class="card goal-empty"><b>Aún no hay metas.</b> Defina sus indicadores (por ejemplo: 40 publicaciones al mes, 500 compartidos, 2.000 seguidores netos) y aquí verá el avance y si van a buen ritmo.</div>'}</section>`;
}

function detail(ctx, i) {
  const g = loadGoals()[i]; if (!g) return; const S = goalState(g, ctx); const { kind } = S;
  const back = Array.from({ length: 6 }, (_, k) => 6 - k).map((b) => { const p = periodFor(g, ctx.ref, b); const v = goalValue(g, ctx, p); const h = isNum(v) && v >= g.target && S.cumulative && !monthlyOnly(g) ? reachedOn(trajectory(g, ctx, p), g.target) : null; return { p, v, h }; });
  const m = modal(`<div class="modal-head"><div><h2>${esc(g.name || S.label)}</h2><div class="small muted">${esc(scopeTxt(g, ctx.state))} · ${PERIODS[g.period] || 'Mensual'} · meta ${fmt(g.target, kind)}</div></div><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <div class="gdet-k"><div><span>Actual</span><b>${val(S.cur, kind)}</b></div><div><span>Avance</span><b>${isNum(S.pct) ? fmt(S.pct, 'dec') + ' %' : '—'}</b></div><div><span>Estado</span><b class="gstat ${S.status[1]}">${S.status[0]}</b></div><div><span>${S.hit ? 'Se logró' : 'Proyección'}</span><b>${S.hit ? (monthlyOnly(g) ? 'Al cierre del mes' : `${fmtD(S.hit.d)} (${daysIn({ from: S.p.from, to: S.hit.d })} días)`) : isNum(S.proj) ? fmt(S.proj, kind) : '—'}</b></div></div>
    ${S.pts.filter((x) => isNum(x.v)).length >= 2 ? '<h3 style="margin:14px 0 6px">Avance del periodo</h3><div class="chart sm"><canvas id="gdTraj"></canvas></div>' : '<p class="small muted" style="margin-top:12px">Los seguidores se registran una vez al mes: no hay avance día a día. Para verlo, importe seguidores con más frecuencia.</p>'}
    <h3 style="margin:14px 0 6px">Periodos anteriores</h3><div class="chart sm"><canvas id="gdHist"></canvas></div>
    <table class="ghist" style="margin-top:10px"><thead><tr><th>Periodo</th><th class="r">Resultado</th><th class="r">¿Cumplida?</th><th class="r">Se logró</th></tr></thead><tbody>
      ${back.map((r) => `<tr><td>${g.period === 'anio' ? r.p.from.slice(0, 4) : `${MES[+r.p.from.slice(5, 7) - 1]} ${r.p.from.slice(0, 4)}`}</td><td class="r">${val(r.v, kind)}</td><td class="r ${isNum(r.v) ? (r.v >= g.target ? 'gok' : 'gno') : ''}">${isNum(r.v) ? (r.v >= g.target ? '✓' : `✗ (${fmt((r.v / g.target) * 100, 'dec')} %)`) : '—'}</td><td class="r">${r.h ? `día ${daysIn({ from: r.p.from, to: r.h.d })}` : '—'}</td></tr>`).join('')}
    </tbody></table>
    <p class="small muted">Aproximación: cada publicación suma con sus cifras más recientes desde el día en que se publicó.</p>`, { wide: true });
  const traj = S.pts; const lbl = traj.map((x) => x.label);
  const ds = [{ label: 'Avance', data: traj.map((x) => x.v), color: '#0F4495', kind }, { label: 'Meta', data: traj.map(() => g.target), color: '#E8561E', borderDash: [6, 4], kind }];
  if (S.cumulative) ds.push({ label: 'Ritmo ideal', data: traj.map((_, k) => (g.target * (k + 1)) / (g.period === 'anio' ? 12 : new Date(+S.p.from.slice(0, 4), +S.p.from.slice(5, 7), 0).getDate())), color: '#9A958E', borderDash: [2, 4], kind });
  if (m.el.querySelector('#gdTraj')) lineChart(m.el.querySelector('#gdTraj'), lbl, ds, { kind: kind === 'pct' ? 'pct' : kind === 'dec' ? 'dec' : 'int' });
  barChart(m.el.querySelector('#gdHist'), back.map((r) => (g.period === 'anio' ? r.p.from.slice(0, 4) : `${MES[+r.p.from.slice(5, 7) - 1]} ${r.p.from.slice(2, 4)}`)), [{ label: S.label, data: back.map((r) => r.v), color: back.map((r) => (isNum(r.v) && r.v >= g.target ? '#2F7D5B' : '#E8561E')), kind }], { kind: kind === 'pct' ? 'pct' : kind === 'dec' ? 'dec' : 'int' });
}

function editor(ctx, idx) {
  const goals = loadGoals(); const g = idx != null ? goals[idx] : { metric: 'posts', plat: 'all', unit: 'all', format: 'all', period: 'mes', target: null, name: '' };
  const s = ctx.state;
  const units = s.units.filter((u) => u.active !== false);
  const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${String(v) === k ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const m = modal(`<div class="modal-head"><h2>${idx != null ? 'Editar meta' : 'Fijar meta'}</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <div class="gform">
      <div class="field"><label>Indicador</label><select class="input" id="gm"><optgroup label="Contenido">${opt(Object.fromEntries(Object.entries(GOAL_METRICS).filter(([k]) => !k.startsWith('f_')).map(([k, v]) => [k, v[0]])), g.metric)}</optgroup><optgroup label="Comunidad (seguidores)">${opt(Object.fromEntries(Object.entries(GOAL_METRICS).filter(([k]) => k.startsWith('f_')).map(([k, v]) => [k, v[0]])), g.metric)}</optgroup></select></div>
      <div class="field"><label>Periodo</label><select class="input" id="gp">${opt(PERIODS, g.period)}</select></div>
      <div class="field"><label>Red</label><select class="input" id="gpl">${opt({ all: 'Todas', ...PLATFORMS }, g.plat)}</select></div>
      <div class="field"><label>Cuenta / facultad</label><select class="input" id="gu">${opt({ all: 'Todas', ...Object.fromEntries(units.map((u) => [u.id, u.name.replace(' (DEMO)', '')])) }, g.unit)}</select></div>
      <div class="field"><label>Tipo de publicación</label><select class="input" id="gf">${opt({ all: 'Todos', ...FORMATS }, g.format)}</select></div>
      <div class="field"><label>Valor objetivo</label><input class="input" id="gt" type="number" min="0" step="any" value="${g.target ?? ''}" placeholder="Ej. 40"><div class="small muted" id="ghint"></div></div>
      <div class="field" style="grid-column:1/-1"><label>Nombre (opcional)</label><input class="input" id="gn" value="${esc(g.name || '')}" placeholder="Ej. Reels de Salud al mes"></div>
    </div>
    <div class="row between" style="margin-top:14px">${idx != null ? '<button class="btn" id="gDel">Eliminar meta</button>' : '<span></span>'}<button class="btn primary" id="gSave">Guardar meta</button></div>`);
  const $ = (q) => m.el.querySelector(q);
  const read = () => ({ metric: $('#gm').value, period: $('#gp').value, plat: $('#gpl').value, unit: $('#gu').value, format: $('#gf').value, target: Number($('#gt').value), name: $('#gn').value.trim() });
  const hint = () => {
    const d = read(); const kind = GOAL_METRICS[d.metric][1];
    const p1 = goalValue(d, ctx, periodFor(d, ctx.ref, 1)), p2 = goalValue(d, ctx, periodFor(d, ctx.ref, 2)), p3 = goalValue(d, ctx, periodFor(d, ctx.ref, 3));
    const hist = [p1, p2, p3].filter(isNum); const avg = hist.length ? hist.reduce((a, b) => a + b, 0) / hist.length : null;
    $('#gf').disabled = d.metric.startsWith('f_');
    $('#ghint').innerHTML = isNum(p1) ? `Periodo anterior: <b>${fmt(p1, kind)}</b>${isNum(avg) && hist.length > 1 ? ` · promedio ${hist.length} periodos: <b>${fmt(avg, kind)}</b>` : ''} <button class="btn ghost sm" id="gSug" type="button">Usar +10 %</button>` : 'Sin histórico para sugerir un valor.';
    $('#gSug')?.addEventListener('click', () => { const base = isNum(avg) ? Math.max(avg, p1) : p1; $('#gt').value = kind === 'int' ? Math.ceil(base * 1.1) : +(base * 1.1).toFixed(2); });
  };
  ['#gm', '#gp', '#gpl', '#gu', '#gf'].forEach((q) => $(q).addEventListener('change', hint)); hint();
  $('#gSave').onclick = () => {
    const d = read(); if (!(d.target > 0)) { toast('Indique un valor objetivo mayor que 0', 'err'); return; }
    if (d.metric.startsWith('f_')) d.format = 'all';
    const arr = loadGoals(); if (idx != null) arr[idx] = d; else arr.push(d); saveGoals(arr); m.close(); toast('Meta guardada'); ctx.rerender();
  };
  $('#gDel')?.addEventListener('click', () => { const arr = loadGoals(); arr.splice(idx, 1); saveGoals(arr); m.close(); ctx.rerender(); });
}

export function bindGoals(el, ctx) {
  el.querySelector('#gAdd')?.addEventListener('click', () => editor(ctx, null));
  el.querySelectorAll('[data-gedit]').forEach((b) => b.addEventListener('click', () => editor(ctx, +b.dataset.gedit)));
  el.querySelectorAll('[data-gdetail]').forEach((b) => b.addEventListener('click', () => detail(ctx, +b.dataset.gdetail)));
}

/** Página Metas: fijar metas y ver cuáles se cumplieron en los periodos anteriores. */
export const goalsView = {
  render(ctx) {
    const goals = loadGoals();
    const N = 6;
    const monthly = goals.filter((g) => g.period !== 'anio');
    const hist = monthly.length ? `<section class="section"><div class="section-head"><h2>¿Se cumplieron?</h2><span class="small muted">Últimos ${N} periodos cerrados, con la meta actual como referencia.</span></div>
      <div class="card"><div class="table-wrap"><table class="ghist"><thead><tr><th>Meta</th>${Array.from({ length: N }, (_, i) => N - i).map((b) => { const p = periodFor({ period: 'mes' }, ctx.ref, b); return `<th class="r">${MES[+p.from.slice(5, 7) - 1]} ${p.from.slice(2, 4)}</th>`; }).join('')}<th class="r">Cumplidas</th></tr></thead><tbody>
      ${monthly.map((g) => {
        const kind = GOAL_METRICS[g.metric]?.[1] || 'int';
        const vals = Array.from({ length: N }, (_, i) => N - i).map((b) => goalValue(g, ctx, periodFor(g, ctx.ref, b)));
        const ok = vals.filter((v) => isNum(v) && v >= g.target).length, withData = vals.filter(isNum).length;
        return `<tr><td><b>${esc(g.name || GOAL_METRICS[g.metric]?.[0] || '')}</b><div class="small muted">Meta: ${fmt(g.target, kind)} · ${esc(scopeTxt(g, ctx.state))}</div></td>${vals.map((v) => `<td class="r ${isNum(v) ? (v >= g.target ? 'gok' : 'gno') : ''}">${isNum(v) ? `${fmt(v, kind)} ${v >= g.target ? '✓' : '✗'}` : '<span class="na">—</span>'}</td>`).join('')}<td class="r"><b>${ok} de ${withData}</b></td></tr>`;
      }).join('')}</tbody></table></div>${goals.some((g) => g.period === 'anio') ? '<p class="small muted">Las metas anuales se muestran solo en el periodo actual.</p>' : ''}</div></section>` : '';
    return `<div class="page-head"><div><h1>Metas</h1><p>Fije indicadores con un valor objetivo y vea el avance del periodo actual y si se cumplieron antes.</p></div></div>
      ${renderGoals(ctx)}${hist}`;
  },
  after(el, ctx) { bindGoals(el, ctx); },
};
