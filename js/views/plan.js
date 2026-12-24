// Planificación de contenido: calendario de piezas planeadas (fecha, hora, red, cuenta, formato, copy y guion),
// horarios sugeridos según el historial de cada cuenta y un modo "Presentar" para mostrar el plan a la facultad.
// Lo que ve cada creador lo filtra la base (RLS): solo sus cuentas y lo planeado a su nombre.
// Flujo: Idea / En producción → se presenta en la reunión → (equipo) Marcar aprobado → Publicado. La aprobación es presencial.
// Cumplimiento: cada pieza aprobada con fecha vencida se cruza con las publicaciones reales sincronizadas de su cuenta.
import { esc, ICONS, modal, toast, confirmBox, PLAT_COLOR, isNum } from '../ui/components.js';
import { PLATFORMS, FORMATS, FORMAT_COLOR, FORMAT_SHORT, FUNNEL, WEEKDAYS, weekdayOf } from '../core/analytics.js';
import { pageHead } from './shared.js';
import { store } from '../core/store.js';
import { firstSlot, isAuto, needList, planInstant, scheduledOf, slots } from '../core/publish.js';
import { byPlan, siblings, collapse, formatFor, placeInDay } from '../core/plan-order.js';
import { enableDrag } from '../ui/dragcal.js';
import { bindQueue, canPublish, ecTime, mountPublish, pieceMenu, whoHtml, queueHtml, refreshJobs, updateNotice, watchPublish } from './publish.js';
import { canRemind, deviceNotice, remindedOf, setReminder } from './aviso.js';
import { afterSave, bindPlatforms, platformChips, automate } from './platforms.js';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const STATUS = { idea: ['Idea', '#9A948A'], borrador: ['En producción', '#D97745'], en_revision: ['En revisión', '#7B5EA7'], cambios: ['Cambios pedidos', '#C2412D'], aprobado: ['Aprobado', '#0F4495'], publicado: ['Publicado', '#2F7D5B'] };
export const COMP = { cumplido: ['A tiempo', '#2F7D5B', '✓'], atrasado: ['Atrasado', '#D9A21B', '!'], no_cumplido: ['No publicado', '#C2412D', '✕'], sin_aprobar: ['Llegó sin aprobar', '#9A948A', '?'], sin_datos: ['Sin datos aún', '#9A948A', '…'], programado: ['Programado', '#6E8BC0', ''] };
const ACT = { enviado: 'Envió a revisión', aprobado: 'Aprobó', cambios: 'Pidió cambios', comentario: 'Comentó', editado: 'Editó' };
const CONTENT = ['title', 'topic', 'account_id', 'format', 'planned_date', 'planned_time', 'copy', 'script', 'funnel_stage', 'objective', 'idea'];
const TOPICS = ['Admisiones y oferta académica', 'Vida estudiantil', 'Académico / educativo', 'Logros y reconocimientos', 'Eventos', 'Institucional', 'Investigación y vinculación', 'Tendencia / entretenimiento'];
const PILLARS_DEFAULT = [{ name: 'Docentes', text: 'Acompañamiento y cercanía' }, { name: 'Vida universitaria', text: '' }, { name: 'Lo vivo, lo demuestro', text: 'Experiencias reales' }, { name: 'Futuro profesional', text: '' }];
const STAGE_TXT = { reconocimiento: 'Awareness (reconocimiento)', consideracion: 'Consideración', conversion: 'Conversión', fidelizacion: 'Fidelización' };
export const briefOf = (s, cr, ym) => (s.plan_briefs || []).find((b) => (b.creator_id || '') === (cr || '') && b.month === ym) || null;
const topicsOf = (s) => [...new Set([...(s.plan_briefs || []).flatMap((b) => (b.pillars || []).map((p) => p.name)), ...TOPICS, ...(s.content_plan || []).map((r) => r.topic), ...(s.posts || []).map((p) => p.topic)].filter(Boolean))];
const isStaffUser = () => store.user.role !== 'creador';
const dd = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const dshort = (d) => (d ? `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3)}` : '—');
const when = (iso) => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const COPY_MAX = { instagram: 2200, facebook: 63206, tiktok: 2200 };
const GUION = `GANCHO (0–3 s): ¿Qué se ve y se dice primero para que no deslicen?
\nDESARROLLO (3–20 s): 2 o 3 ideas, una por toma.
\nCIERRE + LLAMADO A LA ACCIÓN: qué debe hacer la persona (guardar, comentar, inscribirse, link en bio).
\nTEXTO EN PANTALLA:
\nAUDIO / MÚSICA:
\nTOMAS O RECURSOS NECESARIOS:`;

const unitName = (s, id) => (s.units.find((u) => u.id === id)?.name || '').replace(' (DEMO)', '').replace('Institucional UTE', 'UTE oficial');
const accLabel = (a) => `${PLATFORMS[a.platform] || a.platform} · ${a.handle}`;

/** Cuentas sobre las que el usuario puede planificar: el creador solo ve las suyas (la base ya filtra). */
function myAccounts(ctx) {
  const s = ctx.state;
  if (store.user.role === 'creador') return s.accounts;
  return s.accounts;
}

/** Mejores franjas horarias por cuenta (y formato si hay datos), según el impacto histórico de sus publicaciones. */
export function bestHours(ctx, accountId, format = null) {
  const xs = ctx.enriched.filter((x) => x.account_id === accountId && x.published_time && isNum(x.idx) && x.perf !== 'reciente');
  const pick = (list) => {
    const by = new Map();
    for (const x of list) { const h = +x.published_time.slice(0, 2); if (!by.has(h)) by.set(h, []); by.get(h).push(x.idx); }
    return [...by.entries()].filter(([, v]) => v.length >= 3).map(([h, v]) => { v.sort((a, b) => a - b); return { h, n: v.length, idx: v[Math.floor(v.length / 2)] }; }).sort((a, b) => b.idx - a.idx);
  };
  const byFmt = format ? pick(xs.filter((x) => x.format === format)) : [];
  const res = byFmt.length >= 2 ? byFmt : pick(xs);
  const days = WEEKDAYS.map((w, i) => { const v = xs.filter((x) => weekdayOf(x.published_at) === i).map((x) => x.idx).sort((a, b) => a - b); return { w, n: v.length, idx: v.length >= 3 ? v[Math.floor(v.length / 2)] : null }; }).filter((d) => d.idx !== null).sort((a, b) => b.idx - a.idx);
  return { hours: res.slice(0, 3), days: days.slice(0, 2), byFormat: byFmt.length >= 2, n: xs.length };
}

function planned(ctx, allCals = false) {
  const L = ctx.local; const s = ctx.state;
  return (s.content_plan || []).filter((r) => (allCals || L.plCal == null || (r.calendar || '') === L.plCal) && (!L.plAcc || r.account_id === L.plAcc) && (!L.plUnit || r.unit_id === L.plUnit || s.accounts.find((a) => a.id === r.account_id)?.unit_id === L.plUnit)
    && (!L.plCr || r.creator_id === L.plCr) && (!L.plPlat || r.platform === L.plPlat))
    .sort(byPlan);
}

/** Cruza cada pieza con las publicaciones reales de su cuenta. Todo lo planificado con fecha es compromiso (aprobado o no); las ideas no cuentan.
 *  A tiempo: publicada el día planeado (o un día antes). Atrasado: 1 a 7 días después. No publicado: nada en esa ventana. */
export function compliance(s, rows, lastSync = store.lastUpdate?.()) {
  const t = today(); const used = new Set(); const out = new Map();
  const byAcc = new Map();
  for (const p of s.posts || []) { if (!p.account_id || !p.published_at) continue; if (!byAcc.has(p.account_id)) byAcc.set(p.account_id, []); byAcc.get(p.account_id).push(p); }
  const res = (r, p) => { const d = dd(r.planned_date, p.published_at.slice(0, 10));
    const hd = d === 0 && r.planned_time && p.published_time ? Math.round(((+p.published_time.slice(0, 2) * 60 + +p.published_time.slice(3, 5)) - (+r.planned_time.slice(0, 2) * 60 + +r.planned_time.slice(3, 5))) / 6) / 10 : null;
    return { k: d <= 0 ? 'cumplido' : 'atrasado', post: p, late: Math.max(0, d), hourDiff: hd, fmtOk: !r.format || p.format === r.format }; };
  const xs = [...rows].sort((a, b) => (a.planned_date + (a.planned_time || '')).localeCompare(b.planned_date + (b.planned_time || '')));
  for (const r of xs) if (r.post_id) { const p = (s.posts || []).find((x) => x.id === r.post_id); if (p) { used.add(p.id); out.set(r.id, res(r, p)); } }
  const tm = (x) => (x ? +x.slice(0, 2) * 60 + +x.slice(3, 5) : 720);
  const due = [];
  for (const r of xs) {
    if (out.has(r.id)) continue;
    if (r.planned_date >= t) { out.set(r.id, { k: 'programado' }); continue; }
    due.push(r);
  }
  // Dos pasadas: primero lo publicado el mismo día (o uno antes) para que una pieza atrasada no "robe" la publicación de otra puntual.
  for (const [lo, hi] of [[-1, 0], [1, 7]]) {
    for (const r of due) {
      if (out.has(r.id)) continue;
      const c = (byAcc.get(r.account_id) || []).filter((p) => !used.has(p.id)).map((p) => ({ p, d: dd(r.planned_date, p.published_at.slice(0, 10)) })).filter((x) => x.d >= lo && x.d <= hi)
        .sort((a, b) => Math.abs(a.d) - Math.abs(b.d) || (b.p.format === r.format) - (a.p.format === r.format) || Math.abs(tm(a.p.published_time) - tm(r.planned_time)) - Math.abs(tm(b.p.published_time) - tm(r.planned_time)))[0];
      if (c) { used.add(c.p.id); out.set(r.id, res(r, c.p)); }
    }
  }
  for (const r of due) if (!out.has(r.id)) out.set(r.id, { k: lastSync && lastSync.slice(0, 10) <= r.planned_date ? 'sin_datos' : 'no_cumplido' });
  // Si marketing pidió ajustes y el creador no hizo nada, el plan sigue vigente: se evalúa igual y solo se marca que no llegó aprobado.
  return out;
}

/** Resumen de cumplimiento de un mes (para comparar mes a mes). keep filtra piezas (facultad, creador…). */
export function monthStats(s, ym, keep = () => true) {
  const rows = (s.content_plan || []).filter((r) => r.planned_date?.startsWith(ym) && keep(r));
  const comp = compliance(s, rows);
  const due = rows.filter((r) => { const k = comp.get(r.id)?.k; return k && !['programado', 'sin_datos'].includes(k); });
  const c = (k) => due.filter((r) => comp.get(r.id).k === k).length;
  const ok = c('cumplido'), late = c('atrasado'), no = c('no_cumplido');
  const accSet = new Set(rows.map((r) => r.account_id)); const t0 = today();
  const real = (s.posts || []).filter((p) => accSet.has(p.account_id) && p.published_at?.startsWith(ym) && p.published_at < t0);
  const used = new Set([...comp.values()].map((x) => x.post?.id).filter(Boolean));
  return { ym, planned: rows.length, n: due.length, ok, late, no, sa: due.filter((r) => comp.get(r.id).unapproved).length,
    pct: due.length ? (ok + late) / due.length : null, punt: due.length ? ok / due.length : null, outside: real.filter((p) => !used.has(p.id)).length, comp, rows, due };
}
const planMonths = (s, keep = () => true, max = 6) => { const cur = today().slice(0, 7); return [...new Set((s.content_plan || []).filter(keep).map((r) => r.planned_date?.slice(0, 7)).filter((m) => m && m <= cur))].sort().reverse().slice(0, max); };
const light = (n, pct) => (n < 3 || pct === null ? ['Pocas piezas', '#9A948A'] : pct >= 0.85 ? ['Bien', '#2F7D5B'] : pct >= 0.6 ? ['Atención', '#D9A21B'] : ['Crítico', '#C2412D']);
const pctT = (v) => (v === null ? '<span class="na">No disponible</span>' : `${Math.round(v * 100)}%`);
/** Tabla mes a mes. Los planes se pueden editar: muestra el plan tal como está hoy; los cambios quedan en el historial de cada pieza. */
function historyTable(s, keep) {
  const ms = planMonths(s, keep).map((m) => monthStats(s, m, keep));
  if (!ms.length) return '<p class="muted small">Todavía no hay meses con plan para comparar.</p>';
  return `<div class="pl-ctbl-wrap"><table class="tbl pl-ctbl"><thead><tr><th>Mes</th><th>Planificadas</th><th>Vencidas</th><th>A tiempo</th><th>Atrasadas</th><th>No publicadas</th><th>Fuera del plan</th><th>Cumplimiento</th><th>vs mes anterior</th></tr></thead><tbody>
    ${ms.map((m, i) => { const prev = ms[i + 1]; const lt = light(m.n, m.pct); const d = prev && m.pct !== null && prev.pct !== null ? Math.round((m.pct - prev.pct) * 100) : null;
      return `<tr><td>${monthLabel(m.ym)}${m.ym === today().slice(0, 7) ? ' <span class="small muted">(en curso)</span>' : ''}</td><td>${m.planned}</td><td>${m.n}</td><td>${m.ok}</td><td>${m.late}</td><td><b>${m.no}</b></td><td>${m.outside}</td><td><b style="color:${lt[1]}">${pctT(m.pct)}</b></td><td>${d === null ? '—' : `<b style="color:${d >= 0 ? '#2F7D5B' : '#C2412D'}">${d > 0 ? '+' : ''}${d} pp</b>`}</td></tr>`; }).join('')}</tbody></table></div>`;
}

/** Apartado del Dashboard: cumplimiento del plan (mes en curso, mes a mes y por creador). */
export function planDash(ctx) {
  const s = ctx.state; if (!(s.content_plan || []).length) return '';
  const isStaff = isStaffUser(); const ym = today().slice(0, 7);
  const cur = monthStats(s, ym); const prevYm = planMonths(s).find((m) => m < ym); const prev = prevYm ? monthStats(s, prevYm) : null;
  const lt = light(cur.n, cur.pct);
  const byCr = isStaff ? [...new Set(cur.due.map((r) => r.creator_id))].map((id) => { const xs = cur.due.filter((r) => r.creator_id === id); const ok = xs.filter((r) => ['cumplido', 'atrasado'].includes(cur.comp.get(r.id).k)).length; const pct = xs.length ? ok / xs.length : null; return { id, n: xs.length, pct, lt: light(xs.length, pct) }; }).sort((a, b) => (a.pct ?? 2) - (b.pct ?? 2)) : [];
  const k = (l, v, c = '', sub = '') => `<div class="pd-k1"><span>${l}</span><b style="${c ? `color:${c}` : ''}">${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  return `<div class="card dcard pl-dash"><div class="row between"><h3>${isStaff ? 'Mes en curso' : 'Mi plan'} · ${monthLabel(ym)}</h3><a href="#planificacion" class="btn sm" data-goplan="cum">Ver detalle</a></div>
    <div class="pd-k">${k('Cumplimiento', pctT(cur.pct), lt[1], lt[0])}${k('A tiempo', cur.ok, COMP.cumplido[1])}${k('Atrasadas', cur.late, COMP.atrasado[1])}${k('No publicadas', cur.no, COMP.no_cumplido[1])}${k('Planificadas en el mes', cur.planned)}
      ${prev ? k(`Mes anterior (${MONTHS[+prevYm.slice(5) - 1]})`, pctT(prev.pct), light(prev.n, prev.pct)[1], `${prev.n} vencidas`) : ''}</div>
    ${byCr.length ? `<div class="pd-cr">${byCr.map((c) => `<span><i class="dot" style="background:${c.lt[1]}"></i>${esc(crName(s, c.id))} <b>${pctT(c.pct)}</b> <small class="muted">(${c.n})</small></span>`).join('')}</div>` : ''}
    <p class="small muted">Se compara lo planificado con lo publicado en cada cuenta. ${cur.n ? '' : 'Este mes todavía no hay piezas vencidas. '}Coincidir no prueba que el plan cause los resultados.</p>
    <h3 style="margin-top:14px">Mes a mes</h3>${historyTable(s, () => true)}</div>`;
}

/** Contador para el menú: el equipo ve lo que espera su aprobación; el creador, lo que le devolvieron con cambios. */
export function planBadge(st = store.state) {
  return 0; // La aprobación es presencial: no hay bandeja ni pendientes que contar.
}

/** Pide un texto (observación). Devuelve null si se cancela. */
function noteBox(title, text, okLabel, required = false, initial = '') {
  return new Promise((res) => {
    const m = modal(`<div class="modal-head"><h2>${esc(title)}</h2></div><p class="small muted">${text}</p><textarea class="input" id="nbT" rows="4" style="width:100%">${esc(initial)}</textarea>
      <div class="row" style="justify-content:flex-end;margin-top:14px;gap:8px"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="nbOk">${esc(okLabel)}</button></div>`, { onClose: () => res(null) });
    const ta = m.el.querySelector('#nbT'); ta.focus();
    m.el.querySelector('#nbOk').onclick = () => { const v = ta.value.trim(); if (required && !v) { ta.classList.add('err'); ta.placeholder = 'Escriba qué hay que cambiar'; ta.focus(); return; } res(v); m.close(); };
  });
}

const history = (s, id) => (s.plan_events || []).filter((e) => e.plan_id === id).sort((a, b) => (a.at < b.at ? 1 : -1));
const histHtml = (s, id, max = 6) => { const h = history(s, id).slice(0, max); return h.length ? `<ul class="pl-hist">${h.map((e) => `<li><span>${when(e.at)}</span> <b>${esc(e.by_name || '')}</b> ${ACT[e.action] || e.action}${e.note ? `: “${esc(e.note)}”` : ''}</li>`).join('')}</ul>` : ''; };
const reviewBox = (r) => (r.review_note && ['cambios', 'aprobado', 'en_revision'].includes(r.status) ? `<div class="pl-note ${r.status === 'cambios' ? 'warn' : ''}"><b>${r.status === 'cambios' ? 'Cambios pedidos' : 'Observación'}${r.reviewed_by_name ? ` por ${esc(r.reviewed_by_name)}` : ''}${r.reviewed_at ? ` · ${when(r.reviewed_at)}` : ''}</b><p>${esc(r.review_note)}</p></div>` : '');

/** Cuentas en las que sale una pieza (una o varias, si es multicuenta). */
const accTxt = (s, r) => (r._rows || [r]).map((x) => s.accounts.find((a) => a.id === x.account_id)?.handle).filter(Boolean).join(' · ');
const accLines = (s, r) => (r._rows || [r]).map((x) => { const a = s.accounts.find((y) => y.id === x.account_id); return a ? accLabel(a) : ''; }).filter(Boolean);
const WORST = ['no_cumplido', 'atrasado', 'sin_datos', 'cumplido', 'programado'];

function card(r, s, comp) {
  const sib = siblings(s.content_plan || [], r); const n = sib.length;
  const st = STATUS[r.status] || STATUS.idea;
  const cs = (r._rows || [r]).map((x) => comp?.get(x.id)).filter(Boolean).sort((a, b) => WORST.indexOf(a.k) - WORST.indexOf(b.k)); const c = cs[0]; const cc = c && COMP[c.k];
  const av = remindedOf(sib).length; const sc = scheduledOf(s.publish_jobs, sib); const scT = sc && (sc.on < sc.total ? `Programada en ${sc.on} de ${sc.total} cuentas` : 'Programada: sale sola');
  return `<div class="pl-wrap"><button class="pl-card fmt-${esc(r.format || 'otro')} ${r.status === 'cambios' ? 'is-cambios' : ''}" data-plan="${esc(r.id)}" style="--pc:${FORMAT_COLOR[r.format] || '#999'};--sc:${st[1]}" title="${esc(`${r.title}\n${FORMATS[r.format] || ''}\n${accLines(s, { _rows: sib }).join('\n')}\n${scT || (av ? 'Con aviso al celular' : st[0])}${!sc && !av && cc && c.k !== 'programado' ? ` · ${cc[0]}` : ''}`)}">
    ${r.planned_time ? `<span class="pl-t">${esc(r.planned_time)}</span>` : ''}<span class="pl-f" style="--fc:${FORMAT_COLOR[r.format] || '#9A948A'}">${FORMAT_SHORT[r.format] || '·'}</span><span class="pl-n">${esc(r.title)}</span>${sc ? `<i class="pl-ok ${sc.on < sc.total ? 'is-part' : ''}" role="img" aria-label="${scT}" title="${scT}">${ICONS.clockok}</i>` : av ? `<i class="pl-ok" role="img" aria-label="Con aviso al celular" title="Con aviso al celular">${ICONS.bell}</i>` : cc && cc[2] ? `<i class="pl-c" style="--cc:${cc[1]}" title="${cc[0]}">${cc[2]}</i>` : `<i class="pl-s" title="${st[0]}"></i>`}${n > 1 ? `<span class="pl-m">⧉ ${n} cuentas</span>` : ''}</button><button type="button" class="pl-q" data-plq="${esc(r.id)}" aria-haspopup="menu" aria-label="Acciones de ${esc(r.title)}" title="Desprogramar o borrar">⋮</button></div>`;
}

const TABS = () => [...(isStaffUser() ? [['inv', 'Calendarios'], ['cal', 'Calendario'], ['cum', 'Cumplimiento']] : [['inv', 'Mis calendarios'], ['cal', 'Calendario'], ['cum', 'Mi cumplimiento']]), ...(canPublish() ? [['pub', 'Publicación']] : [])];
/** Nombre visible de un calendario: el que le puso el creador, o "Calendario de <mes>". */
const calName = (name, ym) => (name ? name : `Calendario de ${MONTHS[+ym.slice(5, 7) - 1]}`);

export const planView = {
  render(ctx) {
    const s = ctx.state, L = ctx.local;
    L.plMonth ??= today().slice(0, 7); L.plTab ??= 'inv'; if (L.plTab === 'rev') L.plTab = 'inv';
    if (window.__plTab) { L.plTab = window.__plTab; L.plMonth = today().slice(0, 7); delete window.__plTab; }
    const isStaff = isStaffUser();
    const allCals = planned(ctx, true); const all = planned(ctx);
    const badge = { rev: 0 };
    const accs = myAccounts(ctx);
    const unitsWith = s.units.filter((u) => accs.some((a) => a.unit_id === u.id));
    const crs = isStaff ? s.creators.filter((c) => (s.content_plan || []).some((r) => r.creator_id === c.id) || (s.creator_accounts || []).some((x) => x.creator_id === c.id)) : [];
    const ym = L.plMonth; const [y, m] = ym.split('-').map(Number);
    const monthRows = all.filter((r) => r.planned_date.startsWith(ym)); const monthPosts = collapse(monthRows);
    const acts = L.plTab === 'inv' ? `<button class="btn primary" id="plNewCal">+ Nuevo calendario</button>` : L.plTab === 'cal' ? `<button class="btn primary" id="plPresent">${ICONS.play}<span>Presentar</span></button><button class="btn" id="plBrief">${ICONS.flag}<span>Objetivos y pilares</span></button><button class="btn" id="plDoc">${ICONS.file}<span>Documento</span></button><button class="btn primary" id="plNew">+ Nueva pieza</button>` : '';
    const sub = isStaff ? 'Vea los calendarios de cada creador, preséntelos en la reunión y márquelos como aprobados. Luego compare lo planificado con lo publicado.' : 'Arme sus calendarios día por día y preséntelos en la reunión con marketing. Lo planificado se compara con lo que realmente publicó.';
    const filters = `<div class="card cal-top pl-top"><div class="cal-row">
        ${!['rev', 'inv'].includes(L.plTab) ? `<div class="row cal-nav"><button class="btn ghost sm" id="plPrev" aria-label="Mes anterior">‹</button><b class="pl-month">${MONTHS[m - 1]} ${y}</b><button class="btn ghost sm" id="plNext" aria-label="Mes siguiente">›</button><button class="btn ghost sm" id="plToday">Hoy</button></div>` : ''}
        <select class="input sm" id="plUnit" aria-label="Facultad"><option value="">${isStaff ? 'Todas las facultades' : 'Todas mis facultades'}</option>${unitsWith.map((u) => `<option value="${esc(u.id)}" ${L.plUnit === u.id ? 'selected' : ''}>${esc(unitName(s, u.id))}</option>`).join('')}</select>
        ${L.plTab === 'cal' ? (() => { const names = [...new Set(allCals.filter((r) => r.planned_date.startsWith(ym)).map((r) => r.calendar || ''))]; if (L.plCal != null && !names.includes(L.plCal)) names.push(L.plCal); return names.length > 1 || L.plCal ? `<select class="input sm" id="plCal" aria-label="Calendario"><option value="__all" ${L.plCal == null ? 'selected' : ''}>Todos los calendarios del mes</option>${names.map((n) => `<option value="${esc(n)}" ${L.plCal === n ? 'selected' : ''}>${esc(calName(n, ym))}</option>`).join('')}</select>` : ''; })() : ''}
        ${L.plTab === 'cal' ? `<select class="input sm" id="plAcc" aria-label="Cuenta"><option value="">Todas las cuentas</option>${accs.filter((a) => !L.plUnit || a.unit_id === L.plUnit).map((a) => `<option value="${esc(a.id)}" ${L.plAcc === a.id ? 'selected' : ''}>${esc(accLabel(a))}</option>`).join('')}</select>` : ''}
        ${isStaff && crs.length ? `<select class="input sm" id="plCr" aria-label="Creador"><option value="">Todos los creadores</option>${crs.map((c) => `<option value="${esc(c.id)}" ${L.plCr === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
      </div>${L.plTab === 'cal' ? `<div class="cal-row pl-sum"><span><b>${monthPosts.length}</b> piezas en el mes${monthPosts.length < monthRows.length ? ` <span class="muted">(${monthRows.length} publicaciones contando cada cuenta)</span>` : ''}</span>${Object.entries(STATUS).filter(([k]) => ['idea', 'borrador', 'aprobado', 'publicado'].includes(k) || monthRows.some((r) => r.status === k)).map(([k, [l, c]]) => `<span><i class="dot" style="background:${c}"></i>${l} <b>${monthPosts.filter((r) => r.status === k).length}</b></span>`).join('')}</div>` : ''}</div>`;
    const tabs = `<div class="seg pl-tabs" role="tablist">${TABS().map(([k, l]) => `<button class="${L.plTab === k ? 'on' : ''}" data-pltab="${k}" role="tab">${l}${k === 'rev' && badge.rev ? ` <b class="pl-badge">${badge.rev}</b>` : ''}</button>`).join('')}</div>`;
    if (L.plTab === 'pub') return `${pageHead('Planificación', sub, ctx, '')}${tabs}${queueHtml()}`;
    const body = L.plTab === 'inv' ? inventoryTab(ctx, allCals) : L.plTab === 'cum' ? complianceTab(ctx, monthRows) : calendarTab(ctx, monthRows, accs);
    return `${pageHead('Planificación', sub, ctx, acts)}${tabs}${updateNotice()}${guideHtml(ctx, all)}${filters}${body}`;
  },
  after(el, ctx) {
    const L = ctx.local; const s = ctx.state;
    const shift = (k) => { const [y, m] = L.plMonth.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); L.plMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; ctx.rerender(); };
    watchPublish(ctx); deviceNotice(el); if (L.plTab === 'pub') bindQueue(el, ctx);
    el.querySelector('#plPrev')?.addEventListener('click', () => shift(-1));
    el.querySelector('#plNext')?.addEventListener('click', () => shift(1));
    el.querySelector('#plToday')?.addEventListener('click', () => { L.plMonth = today().slice(0, 7); ctx.rerender(); });
    el.querySelector('#plUnit')?.addEventListener('change', (e) => { L.plUnit = e.target.value || null; L.plAcc = null; ctx.rerender(); });
    el.querySelector('#plAcc')?.addEventListener('change', (e) => { L.plAcc = e.target.value || null; ctx.rerender(); });
    el.querySelector('#plCal')?.addEventListener('change', (e) => { L.plCal = e.target.value === '__all' ? null : e.target.value; ctx.rerender(); });
    el.querySelector('#plCr')?.addEventListener('change', (e) => { L.plCr = e.target.value || null; ctx.rerender(); });
    el.querySelector('#plNew')?.addEventListener('click', () => { const d = L.plMonth <= today().slice(0, 7) ? today() : `${L.plMonth}-01`; if (canPublish() && store.canAutomate()) openEditor(ctx, { planned_date: d }); else quickAdd(ctx, d); }); // directo a subir y automatizar
    el.querySelector('#plNewCal')?.addEventListener('click', () => newCalendar(ctx));
    el.querySelector('#plNewCal2')?.addEventListener('click', () => newCalendar(ctx));
    el.querySelector('#plBrief')?.addEventListener('click', () => { const cr = scopeCr(L); if (isStaffUser() && !cr) { toast('Elija primero un creador en el filtro'); return; } openBrief(ctx, cr, L.plMonth); });
    const monthRows = () => planned(ctx).filter((r) => r.planned_date.startsWith(L.plMonth));
    el.querySelector('#plPresent')?.addEventListener('click', () => present(ctx));
    el.querySelector('#plDoc')?.addEventListener('click', () => approvalDoc(ctx, monthRows()));
    if (L.plOpen) { const r = (s.content_plan || []).find((x) => x.id === L.plOpen); L.plOpen = null; if (r) setTimeout(() => openEditor(ctx, r)); }
    if (L.plTab === 'cal') enableDrag(el, {
      onMonth: shift,
      months: () => { const m = Number(L.plMonth.slice(5, 7)) - 1; return [MONTHS[(m + 11) % 12], MONTHS[(m + 1) % 12]]; },
      label: (date, pos) => [`${WEEKDAYS[weekdayOf(date)]} ${dshort(date)}`, pos, date < today() ? 'ya pasó' : ''].filter(Boolean).join(' · '),
      onDrop: (id, date, beforeId) => movePiece(ctx, id, date, beforeId),
    });
    el.addEventListener('click', async (e) => {
      const tb = e.target.closest('[data-pltab]'); if (tb) { L.plTab = tb.dataset.pltab; ctx.rerender(); return; }
      const pq = e.target.closest('[data-plq]'); if (pq) { pieceMenu(pq, pq.dataset.plq, { open: (r) => openEditor(ctx, r), after: () => ctx.rerender() }); return; }
      const c = e.target.closest('[data-plan]'); if (c) { const r = (s.content_plan || []).find((x) => x.id === c.dataset.plan); if (r) openEditor(ctx, r); return; }
      const gd = e.target.closest('[data-guide]'); if (gd) { try { localStorage.setItem('uteci:plGuide', gd.dataset.guide); } catch { /* */ } ctx.rerender(); return; }
      const ga = e.target.closest('[data-gact]'); if (ga) { const a = ga.dataset.gact;
        if (a === 'newcal') newCalendar(ctx);
        else if (a === 'present') present(ctx);
        else if (a === 'brief') { const cr = scopeCr(L); if (isStaffUser() && !cr) { toast('Elija primero un creador'); return; } openBrief(ctx, cr, L.plMonth); }
        else { L.plTab = a; ctx.rerender(); }
        return; }
      const iv = e.target.closest('[data-inv]'); if (iv) {
        const [cr, ym, cal] = iv.dataset.inv.split('|'); L.plMonth = ym; L.plAcc = null; L.plCal = cal; if (isStaffUser()) L.plCr = cr || null;
        const xs = planned(ctx).filter((r) => r.planned_date.startsWith(ym) && (!isStaffUser() || (r.creator_id || '') === cr));
        const act = iv.dataset.act;
        if (act === 'open') { L.plTab = 'cal'; ctx.rerender(); }
        else if (act === 'doc') approvalDoc(ctx, xs);
        else if (act === 'present') present(ctx);
        else if (act === 'brief') openBrief(ctx, isStaffUser() ? cr : store.user.creator_id || '', ym);
        else if (act === 'rename') {
          const nm = await noteBox('Renombrar calendario', 'Ej.: Campaña Enero, Veterinaria, Admisiones. Déjelo vacío para "Calendario de mes".', 'Guardar nombre', false, cal); if (nm === null) return;
          try { for (const r of xs) await store.savePlan({ id: r.id, calendar: nm.trim().slice(0, 60) }); L.plCal = nm.trim().slice(0, 60); toast('Nombre guardado'); ctx.rerender(); } catch (err) { toast('No se pudo renombrar: ' + err.message); }
        } else if (act === 'approve') {
          if (!(await confirmBox('Marcar aprobado', `Se registra que <b>${esc(calName(cal, ym))}</b> (${xs.length} piezas) se aprobó en la reunión. El creador lo verá como aprobado.`, 'Marcar aprobado'))) return;
          try { await store.reviewPlans(xs.map((r) => r.id), 'aprobado', 'Aprobado en reunión'); toast('Calendario aprobado'); ctx.rerender(); } catch (err) { toast('No se pudo: ' + err.message); }
        } else if (act === 'del') {
          if (!(await confirmBox('Eliminar calendario', `Se eliminarán las <b>${xs.length}</b> piezas de "${esc(calName(cal, ym))}". No afecta publicaciones ni métricas, pero no se puede deshacer.`, 'Eliminar', true))) return;
          try { for (const r of xs) await store.deletePlan(r.id); L.plCal = null; toast('Calendario eliminado'); ctx.rerender(); } catch (err) { toast('No se pudo eliminar: ' + err.message); }
        }
        return;
      }
      const g = e.target.closest('[data-group]'); if (g) {
        const ids = g.dataset.group.split(','); const rows = (s.content_plan || []).filter((r) => ids.includes(r.id));
        if (g.dataset.act === 'review') reviewDeck(ctx, rows);
        else if (g.dataset.act === 'doc') approvalDoc(ctx, rows);
        else if (g.dataset.act === 'approve') {
          if (!(await confirmBox('Aprobar todo', `Se aprobarán <b>${rows.length}</b> piezas tal como están. El creador verá que están aprobadas.`, 'Aprobar todo'))) return;
          try { await store.reviewPlans(ids, 'aprobado'); toast(`${ids.length} piezas aprobadas`); ctx.rerender(); } catch (err) { toast('No se pudo aprobar: ' + err.message); }
        }
        return;
      }
      const d = e.target.closest('[data-newday]'); if (d && (e.target.closest('.pl-add') || e.target === d || e.target.closest('.cal-d'))) quickAdd(ctx, d.dataset.newday);
    });
  },
};

/** Mueve una pieza en el calendario. Se ve de inmediato, se guarda por detrás y se puede deshacer. */
async function movePiece(ctx, id, date, beforeId) {
  const L = ctx.local, all = ctx.state.content_plan || []; const r = all.find((x) => x.id === id); if (!r) return;
  if (date !== r.planned_date && date < today()) { toast('Ese día ya pasó. Muévala a hoy o a una fecha futura.'); return; }
  const sameDay = r.planned_date === date;
  const patches = placeInDay(all, planned(ctx).filter((x) => x.planned_date === date), id, date, beforeId); if (!patches.length) return;
  if (sameDay && !store.planHas('sort_order')) { toast('Para guardar el orden dentro del día falta activar un cambio en la base de datos (plan-multicuenta.sql).'); return; }
  const locked = !sameDay && !isStaffUser() && siblings(all, r).some((x) => ['aprobado', 'publicado'].includes(x.status));
  if (locked && !(await confirmBox('Mover una pieza aprobada', `<b>${esc(r.title)}</b> ya está aprobada. Si la pasa al ${dshort(date)}, marketing tendrá que revisarla otra vez.`, 'Mover y enviar a revisión'))) return;
  const undo = patches.map((p) => { const o = all.find((x) => x.id === p.id); return { id: p.id, ...('planned_date' in p ? { planned_date: o.planned_date } : {}), ...('sort_order' in p ? { sort_order: o.sort_order ?? null } : {}) }; });
  const save = async (ps, d) => {
    const saving = store.movePlans(ps); if (!d.startsWith(L.plMonth)) L.plMonth = d.slice(0, 7); ctx.rerender();
    try { await saving; return true; } catch (err) { ctx.rerender(); document.querySelector('.toast.pl-undo')?.remove(); toast(`No se pudo guardar el cambio: ${err.message}. La pieza volvió a su lugar.`, 'err'); return false; }
  };
  const saved = save(patches, date);
  document.querySelector('.toast.pl-undo')?.remove(); toast(sameDay ? 'Orden actualizado' : locked ? `Movida al ${dshort(date)} y enviada a revisión` : `Movida al ${dshort(date)}`, 'pl-undo');
  if (locked) return; // deshacer no devolvería la aprobación
  const t = document.querySelector('.toast.pl-undo'); const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Deshacer'; t.append(b);
  b.onclick = async () => { t.remove(); if (await saved && await save(undo, r.planned_date)) toast('Listo, quedó como estaba'); };
}

/** Guía paso a paso (visible, se puede ocultar). Marca lo hecho y resalta el siguiente paso. */
const guideOff = () => { try { return localStorage.getItem('uteci:plGuide') === 'off'; } catch { return false; } };
function guideHtml(ctx, all) {
  const s = ctx.state, L = ctx.local; const isStaff = isStaffUser();
  if (guideOff()) return `<div class="pl-guide-min"><button class="btn ghost sm" data-guide="on">¿Cómo funciona? Ver guía</button></div>`;
  let steps;
  if (!isStaff) {
    const ym = L.plMonth || today().slice(0, 7); const rows = all.filter((r) => r.planned_date.startsWith(ym));
    const hasB = !!briefOf(s, store.user.creator_id || '', ym);
    steps = [
      ['Crear el calendario del mes', rows.length > 0 || hasB, 'newcal'],
      ['Tocar cada día y escribir qué se publica', rows.length > 0, 'cal'],
      ['Presentarlo en la reunión con marketing', rows.length > 0 && rows.every((r) => ['aprobado', 'publicado'].includes(r.status)), 'present'],
      ['Publicar y ver mi cumplimiento', false, 'cum'],
    ];
    steps.ym = ym;
  } else {
    steps = [['Abrir los calendarios de cada creador', false, 'inv'], ['Presentarlos en la reunión y marcar aprobado', false, 'inv'], ['Ver cumplimiento por creador y mes', false, 'cum']];
  }
  const cur = steps.findIndex(([, done]) => !done);
  return `<div class="pl-guide keep"><div class="pl-gsteps">${steps.map(([l, done, act], i) => `<button class="pl-gs ${done ? 'done' : ''} ${i === cur ? 'now' : ''}" data-gact="${act}"><i>${done ? '✓' : i + 1}</i><span>${l}</span></button>`).join('<span class="pl-garrow">›</span>')}</div>
    <button class="btn ghost sm" data-guide="off" title="Ocultar la guía">Ocultar</button></div>${!isStaff && steps.ym ? `<p class="small muted keep pl-gnote">Guía de ${monthLabel(steps.ym)}. Todo se puede editar después. La aprobación se hace en la reunión: use Presentar para mostrarlo.</p>` : ''}`;
}

/** Último cambio de un conjunto de piezas: lo más reciente entre ediciones guardadas y eventos de revisión. */
function lastTouch(s, rows) {
  let best = null;
  const take = (at, by) => { if (at && (!best || at > best.at)) best = { at, by }; };
  const ids = new Set(rows.map((r) => r.id));
  for (const r of rows) take(r.updated_at || r.created_at, r.updated_by_name || r.created_by_name);
  for (const e of s.plan_events || []) if (ids.has(e.plan_id)) take(e.at, e.by_name);
  return best;
}

/** Inventario: un calendario por creador y mes, con estado, cumplimiento y última modificación. */
function inventoryTab(ctx, all) {
  const s = ctx.state; const isStaff = isStaffUser(); const curYm = today().slice(0, 7);
  const g = new Map();
  for (const r of all) { const k = `${isStaff ? r.creator_id || '' : ''}|${r.planned_date.slice(0, 7)}|${r.calendar || ''}`; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
  const cals = [...g.entries()].map(([k, xs]) => { const [cr, ym, cal] = k.split('|'); return { k, cr, ym, cal, xs, lt: lastTouch(s, xs) }; })
    .sort((a, b) => b.ym.localeCompare(a.ym) || (b.lt?.at || '').localeCompare(a.lt?.at || ''));
  if (!cals.length) return `<div class="card dcard pl-empty keep"><h3>${isStaff ? 'Todavía no hay calendarios' : 'Todavía no tiene calendarios'}</h3><p class="muted">${isStaff ? 'Cuando un creador planifique un mes aparecerá aquí, con su estado y la última modificación.' : 'Cree su primer calendario: elija el mes, póngale un nombre si quiere y toque cada día para agregar lo que va a publicar.'}</p><button class="btn primary" id="plNewCal2">+ Nuevo calendario</button></div>`;
  return `<div class="pl-inv">${cals.map((c) => {
    const ps = collapse(c.xs); const n = ps.length; const sts = Object.keys(STATUS).map((k) => [k, ps.filter((r) => r.status === k).length]).filter(([, v]) => v);
    const keep = (r) => (!isStaff || (r.creator_id || '') === c.cr) && (r.calendar || '') === c.cal;
    const ms = c.ym <= curYm ? monthStats(s, c.ym, keep) : null; const lt = ms && ms.n ? light(ms.n, ms.pct) : null;
    const accs = [...new Set(c.xs.map((r) => s.accounts.find((a) => a.id === r.account_id)?.handle).filter(Boolean))];
    const units = [...new Set(c.xs.map((r) => unitName(s, r.unit_id || s.accounts.find((a) => a.id === r.account_id)?.unit_id)).filter(Boolean))];
    const tag = c.ym === curYm ? '<span class="pill p-hi">En curso</span>' : c.ym > curYm ? '<span class="pill">Próximo</span>' : '<span class="pill p-lo">Cerrado</span>';
    const ok = c.xs.every((r) => ['aprobado', 'publicado'].includes(r.status));
    return `<div class="card pl-invc">
      <div class="pl-invh"><div><b class="pl-invm">${esc(calName(c.cal, c.ym))}</b> ${tag}${ok ? ' <span class="pill p-ok">✓ Aprobado</span>' : ''}<div class="small muted">${monthLabel(c.ym)}</div>${isStaff ? `<div class="pl-invcr">${esc(crName(s, c.cr))}</div>` : ''}</div>
        ${lt ? `<div class="pl-invp" style="color:${lt[1]}" title="Cumplimiento: ${lt[0]}"><b>${pctT(ms.pct)}</b><small>cumplido</small></div>` : ''}</div>
      <div class="small muted">${esc(units.join(', '))}${accs.length ? ` · ${esc(accs.join(', '))}` : ''}</div>
      <div class="pl-bar" title="${sts.map(([k, v]) => `${STATUS[k][0]}: ${v}`).join(' · ')}">${sts.map(([k, v]) => `<i style="flex:${v};background:${STATUS[k][1]}"></i>`).join('')}</div>
      <div class="pl-invs"><span><b>${n}</b> pieza${n > 1 ? 's' : ''}</span>${sts.map(([k, v]) => `<span><i class="dot" style="background:${STATUS[k][1]}"></i>${STATUS[k][0]} ${v}</span>`).join('')}</div>
      ${fmtLegend(ps, 'pl-invf')}
      <div class="pl-invl">Última modificación: <b>${c.lt ? when(c.lt.at) : '—'}</b>${c.lt?.by ? ` por ${esc(c.lt.by)}` : ''}</div>
      <div class="row pl-inva"><button class="btn primary sm" data-inv="${esc(c.k)}" data-act="open">Abrir y editar</button><button class="btn sm" data-inv="${esc(c.k)}" data-act="present">${ICONS.play}<span>Presentar</span></button><button class="btn sm" data-inv="${esc(c.k)}" data-act="rename">Renombrar</button><button class="btn sm" data-inv="${esc(c.k)}" data-act="doc">Documento</button>${isStaff && !ok ? `<button class="btn sm" data-inv="${esc(c.k)}" data-act="approve" title="Registra que se aprobó en la reunión">✓ Marcar aprobado</button>` : ''}<button class="btn ghost sm danger" data-inv="${esc(c.k)}" data-act="del">Eliminar</button></div>
    </div>`; }).join('')}</div>`;
}

/** Crear un calendario = elegir mes (y creador si es el equipo) y empezar a cargar piezas en ese mes. */
function newCalendar(ctx) {
  const s = ctx.state, L = ctx.local; const isStaff = isStaffUser();
  const d = new Date(); const nx = new Date(d.getFullYear(), d.getMonth() + 1, 1); const def = `${nx.getFullYear()}-${pad(nx.getMonth() + 1)}`;
  const crs = isStaff ? s.creators.filter((c) => (s.creator_accounts || []).some((x) => x.creator_id === c.id) || (s.content_plan || []).some((r) => r.creator_id === c.id)) : [];
  const m = modal(`<div class="modal-head"><h2>Nuevo calendario</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <div class="pl-form" style="grid-template-columns:1fr 1fr"><label class="pl-wide">Nombre <span class="muted small">(opcional)</span><input class="input" id="ncN" maxlength="60" placeholder="Ej.: Campaña Enero, Veterinaria, Admisiones"></label><label>Mes <input class="input" type="month" id="ncM" value="${def}"></label>
    ${isStaff ? `<label>Creador <select class="input" id="ncC"><option value="">Sin asignar</option>${(crs.length ? crs : s.creators).map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>` : ''}</div>
    <p class="small muted keep">Puede tener varios calendarios en el mismo mes (por campaña, por cuenta…). Luego toque cada día para agregar lo que va a publicar. Si ya existe uno con ese nombre y mes, se abre ese.</p>
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:12px"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="ncOk">Abrir calendario</button></div>`);
  m.el.querySelector('#ncOk').onclick = () => {
    const ym = m.el.querySelector('#ncM').value; if (!/^\d{4}-\d{2}$/.test(ym)) { toast('Elija un mes'); return; }
    const cr = isStaff ? m.el.querySelector('#ncC').value : (store.user.creator_id || '');
    const nm = m.el.querySelector('#ncN').value.trim().slice(0, 60);
    const exists = (s.content_plan || []).some((r) => r.planned_date.startsWith(ym) && (r.calendar || '') === nm && (!isStaff || (r.creator_id || '') === cr));
    m.close(); L.plMonth = ym; L.plTab = 'cal'; L.plAcc = null; L.plCal = nm; if (isStaff) L.plCr = cr || null; ctx.rerender();
    toast(exists ? 'Ese calendario ya existía: se abrió para editar' : 'Toque un día del calendario para agregar su primera pieza');
  };
}

function calendarTab(ctx, rows, accs) {
  const s = ctx.state, L = ctx.local; const ym = L.plMonth; const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate(); const comp = compliance(s, rows);
  const byDay = new Map(); for (const r of rows) { if (!byDay.has(r.planned_date)) byDay.set(r.planned_date, []); byDay.get(r.planned_date).push(r); }
  const first = weekdayOf(`${ym}-01`); const cells = [];
  for (let i = 0; i < first; i++) cells.push('<div class="cal-cell off"></div>');
  for (let d = 1; d <= last; d++) {
    const key = `${ym}-${pad(d)}`; const xs = byDay.get(key) || [];
    cells.push(`<div class="cal-cell pl-cell ${key === today() ? 'ref' : ''} ${key < today() ? 'past' : ''}" data-newday="${key}"><div class="cal-d"><b data-wd="${WEEKDAYS[weekdayOf(key)]}">${d}</b><button class="pl-add" data-newday="${key}" title="Planificar en este día" aria-label="Planificar el ${d}">+</button></div>${collapse(xs).map((r) => card(r, s, comp)).join('')}</div>`);
  }
  const sugAccs = (L.plAcc ? accs.filter((a) => a.id === L.plAcc) : accs.filter((a) => !L.plUnit || a.unit_id === L.plUnit)).slice(0, 6);
  const sug = sugAccs.map((a) => ({ a, b: bestHours(ctx, a.id) })).filter((x) => x.b.hours.length);
  return `${fmtLegend(collapse(rows))}<p class="small muted keep pl-draghint"><span class="dh-m">Arrastre una pieza a otro día o entre dos piezas para ordenarlas. Para otro mes, llévela al nombre del mes que aparece arriba. Con teclado: Alt + flechas.</span><span class="dh-t">Mantenga presionada una pieza y muévala a otro día o entre dos piezas.</span></p><div class="cal pl-cal">${WEEKDAYS.map((w) => `<div class="cal-h">${w}</div>`).join('')}${cells.join('')}</div>
    <p class="small muted pl-legend">Marcas en piezas vencidas: ${['cumplido', 'atrasado', 'no_cumplido'].map((k) => `<span><i class="pl-c" style="--cc:${COMP[k][1]}">${COMP[k][2]}</i> ${COMP[k][0]}</span>`).join(' ')}</p>
    <div class="card dcard" style="margin-top:14px"><h3>Horarios sugeridos por cuenta</h3>
      ${sug.length ? `<div class="pl-sug">${sug.map(({ a, b }) => `<div><div><span class="dot" style="background:${PLAT_COLOR[a.platform]}"></span> <b>${esc(a.handle)}</b> <span class="small muted">${PLATFORMS[a.platform]}</span></div>
        <div class="small">${b.hours.map((h) => `<span class="pill p-hi">${pad(h.h)}:00</span>`).join(' ')} ${b.days.length ? `<span class="muted">· mejores días: ${b.days.map((d) => d.w).join(', ')}</span>` : ''}</div></div>`).join('')}</div>
        <p class="small muted">Horas en las que las publicaciones de cada cuenta rindieron más frente a su propio promedio (mínimo 3 publicaciones por hora). Es una guía, no una garantía: coincidir no prueba causa.</p>`
      : '<p class="small muted">Todavía no hay historial suficiente (hora de publicación y alcance) para sugerir horarios en estas cuentas.</p>'}</div>`;
}

/** Leyenda de formatos: código + color, con cuántas piezas hay de cada uno. */
const FMT_ORDER = ['reel', 'carrusel', 'imagen', 'historia', 'video', 'tiktok', 'otro'];
function fmtLegend(rows, cls = '') {
  return `<div class="fmt-legend ${cls}"><b class="fl-t">Códigos de formato</b>${FMT_ORDER.map((f) => { const n = rows.filter((r) => r.format === f).length; return `<span class="${n ? '' : 'zero'}"><b class="fcode" style="--fc:${FORMAT_COLOR[f]}">${FORMAT_SHORT[f]}</b>${FORMATS[f]}${n ? ` <em>${n}</em>` : ''}</span>`; }).join('')}</div>`;
}
const fcode = (f) => `<b class="fcode" style="--fc:${FORMAT_COLOR[f] || '#9A948A'}">${FORMAT_SHORT[f] || '·'}</b>`;

const scopeCr = (L) => (isStaffUser() ? L.plCr || '' : store.user.creator_id || '');
const crName = (s, id) => s.creators.find((c) => c.id === id)?.name || 'Sin creador asignado';
const monthLabel = (ym) => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
function groups(rows) {
  const g = new Map();
  for (const r of rows) { const k = `${r.creator_id || ''}|${r.planned_date.slice(0, 7)}`; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
  return [...g.entries()].map(([k, xs]) => ({ cr: k.split('|')[0], ym: k.split('|')[1], xs, sent: xs.map((r) => r.submitted_at || r.updated_at || '').sort().at(-1) })).sort((a, b) => (a.sent < b.sent ? -1 : 1));
}
const pieceRow = (s, r, extra = '') => { const a = s.accounts.find((x) => x.id === r.account_id); return `<div class="pl-row" data-plan="${esc(r.id)}" role="button" tabindex="0"><span class="pl-rd">${dshort(r.planned_date)}${r.planned_time ? ` · ${esc(r.planned_time)}` : ''}</span><span><i class="dot" style="background:${PLAT_COLOR[r.platform]}"></i> ${esc(a?.handle || '')}</span><span class="pl-rf">${esc(FORMATS[r.format] || '')}</span><b class="pl-rt">${esc(r.title)}</b>${extra}</div>`; };

function reviewTab(ctx, all) {
  const s = ctx.state; const isStaff = isStaffUser();
  const pend = all.filter((r) => r.status === 'en_revision'); const camb = all.filter((r) => r.status === 'cambios');
  const okRecent = all.filter((r) => r.status === 'aprobado' && r.reviewed_at).sort((a, b) => (a.reviewed_at < b.reviewed_at ? 1 : -1)).slice(0, 10);
  if (isStaff) {
    const gs = groups(pend);
    return `<div class="card dcard"><h3>Esperando su aprobación <span class="muted">(${pend.length})</span></h3>
      ${gs.length ? gs.map((g) => { const ids = g.xs.map((r) => r.id).join(','); const units = [...new Set(g.xs.map((r) => unitName(s, r.unit_id || s.accounts.find((a) => a.id === r.account_id)?.unit_id)).filter(Boolean))];
        return `<div class="pl-group"><div class="pl-gh"><div><b>${esc(crName(s, g.cr))}</b> · ${monthLabel(g.ym)} <span class="muted small">· ${esc(units.join(', '))} · ${g.xs.length} pieza${g.xs.length > 1 ? 's' : ''} · enviado ${when(g.sent)}</span></div>
          <div class="row" style="gap:6px"><button class="btn sm" data-group="${ids}" data-act="doc">Documento</button><button class="btn sm" data-group="${ids}" data-act="approve">Aprobar todo</button><button class="btn primary sm" data-group="${ids}" data-act="review">Revisar una por una</button></div></div>
          ${g.xs.map((r) => pieceRow(s, r, r.review_note ? '<span class="pill p-lo">reenviada</span>' : '')).join('')}</div>`; }).join('')
      : '<p class="muted">No hay piezas esperando su aprobación. Cuando un creador envíe su plan aparecerá aquí, agrupado por creador y mes.</p>'}</div>
      <div class="pl-grid2" style="margin-top:14px"><div class="card dcard"><h3>Devueltas con cambios <span class="muted">(${camb.length})</span></h3><p class="small muted keep">Esperan corrección del creador. Si no corrige, el plan sigue igual.</p>${camb.map((r) => pieceRow(s, r, `<span class="small muted">${esc(crName(s, r.creator_id))}</span>`)).join('') || '<p class="muted small">Ninguna.</p>'}</div>
      <div class="card dcard"><h3>Aprobadas recientemente</h3>${okRecent.map((r) => pieceRow(s, r, `<span class="small muted">${esc(r.reviewed_by_name || '')} · ${when(r.reviewed_at)}</span>`)).join('') || '<p class="muted small">Ninguna todavía.</p>'}</div></div>`;
  }
  const next = all.filter((r) => r.status === 'aprobado' && r.planned_date >= today());
  return `<div class="card dcard"><h3>Para corregir <span class="muted">(${camb.length})</span></h3>
      ${camb.length ? camb.map((r) => `<div class="pl-fix">${pieceRow(s, r)}${reviewBox(r)}</div>`).join('') + '<p class="small muted keep">Abra cada pieza, corrija y use "Guardar y reenviar a revisión".</p>' : '<p class="muted">No tiene piezas con cambios pedidos.</p>'}</div>
    <div class="pl-grid2" style="margin-top:14px"><div class="card dcard"><h3>En revisión <span class="muted">(${pend.length})</span></h3><p class="small muted keep">Enviadas; esperan respuesta de marketing. Puede seguir editándolas o retirarlas.</p>${pend.map((r) => pieceRow(s, r, `<span class="small muted">enviada ${when(r.submitted_at)}</span>`)).join('') || '<p class="muted small">Ninguna.</p>'}</div>
    <div class="card dcard"><h3>Aprobadas por publicar <span class="muted">(${next.length})</span></h3>${next.map((r) => pieceRow(s, r)).join('') || '<p class="muted small">Ninguna.</p>'}</div></div>`;
}

function complianceTab(ctx, rows) {
  const s = ctx.state, L = ctx.local; const isStaff = isStaffUser();
  const comp = compliance(s, rows); const keepIds = new Set(planned(ctx).map((r) => r.id));
  const due = rows.filter((r) => { const k = comp.get(r.id)?.k; return k && !['programado', 'sin_datos'].includes(k); });
  const cnt = (xs, k) => xs.filter((r) => comp.get(r.id)?.k === k).length;
  const stat = (xs) => { const n = xs.length; const ok = cnt(xs, 'cumplido'), late = cnt(xs, 'atrasado'), no = cnt(xs, 'no_cumplido'), sa = xs.filter((r) => comp.get(r.id)?.unapproved).length;
    const pct = n ? (ok + late) / n : null; const punt = n ? ok / n : null;
    const light = n < 3 ? ['Pocas piezas', '#9A948A'] : pct >= 0.85 ? ['Bien', '#2F7D5B'] : pct >= 0.6 ? ['Atención', '#D9A21B'] : ['Crítico', '#C2412D'];
    return { n, ok, late, no, sa, pct, punt, light }; };
  const T = stat(due);
  const pctTxt = (v) => (v === null ? '<span class="na">No disponible</span>' : `${Math.round(v * 100)}%`);
  const table = (title, keyOf, nameOf) => { const g = new Map(); for (const r of due) { const k = keyOf(r) || ''; if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
    const lines = [...g.entries()].map(([k, xs]) => ({ k, st: stat(xs) })).sort((a, b) => (a.st.pct ?? 2) - (b.st.pct ?? 2));
    return `<div class="card dcard"><h3>${title}</h3>${lines.length ? `<div class="pl-ctbl-wrap"><table class="tbl pl-ctbl"><thead><tr><th></th><th>Vencidas</th><th>A tiempo</th><th>Atrasadas</th><th>No publicadas</th><th>Cumplimiento</th></tr></thead><tbody>
      ${lines.map(({ k, st }) => `<tr><td><i class="dot" style="background:${st.light[1]}" title="${st.light[0]}"></i> ${esc(nameOf(k))}</td><td>${st.n}</td><td>${st.ok}</td><td>${st.late}</td><td><b>${st.no}</b></td><td><b style="color:${st.light[1]}">${pctTxt(st.pct)}</b> <span class="small muted">${st.light[0]}</span></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">Sin piezas vencidas en este mes.</p>'}</div>`; };
  // Por tipo de contenido: lo aprobado y vencido frente a lo realmente publicado en las cuentas con plan.
  const accSet = new Set(rows.map((r) => r.account_id)); const t0 = today();
  const real = (s.posts || []).filter((p) => accSet.has(p.account_id) && p.published_at.startsWith(L.plMonth) && p.published_at < t0);
  const usedIds = new Set([...comp.values()].map((c) => c.post?.id).filter(Boolean));
  const fmts = [...new Set([...due.map((r) => r.format || 'otro'), ...real.map((p) => p.format || 'otro')])];
  const typeTbl = fmts.length ? `<div class="card dcard"><h3>Por tipo de contenido</h3><div class="pl-ctbl-wrap"><table class="tbl pl-ctbl"><thead><tr><th>Tipo</th><th>Planificadas (vencidas)</th><th>Publicadas del plan</th><th>De ellas, con otro formato</th><th>Cumplimiento</th><th>Publicaciones reales del mes</th><th>Fuera del plan</th></tr></thead><tbody>
    ${fmts.map((f) => { const xs = due.filter((r) => (r.format || 'otro') === f); const pub = xs.filter((r) => ['cumplido', 'atrasado'].includes(comp.get(r.id).k)); const otro = pub.filter((r) => comp.get(r.id).fmtOk === false).length;
      const rp = real.filter((p) => (p.format || 'otro') === f); const fuera = rp.filter((p) => !usedIds.has(p.id)).length; const pc = xs.length ? pub.length / xs.length : null;
      const col = pc === null ? '#9A948A' : pc >= 0.85 ? '#2F7D5B' : pc >= 0.6 ? '#D9A21B' : '#C2412D';
      return `<tr><td><span class="pr-fmt" style="--fc:${FORMAT_COLOR[f] || '#999'}">${esc(FORMATS[f] || f)}</span></td><td>${xs.length}</td><td>${pub.length}</td><td>${otro}</td><td><b style="color:${col}">${pctTxt(pc)}</b></td><td>${rp.length}</td><td>${fuera}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="small muted">"Fuera del plan" = publicaciones reales de esas cuentas en el mes que no corresponden a ninguna pieza planificada. Cuentan solo las cuentas que tienen plan en el filtro elegido.</p></div>` : '';
  const topicsIn = [...new Set(due.map((r) => r.topic).filter(Boolean))];
  const fails = due.filter((r) => ['no_cumplido', 'atrasado'].includes(comp.get(r.id).k)).sort((a, b) => a.planned_date.localeCompare(b.planned_date));
  const pend = rows.filter((r) => comp.get(r.id)?.k === 'sin_datos').length;
  const ym = L.plMonth;
  return `<div class="kpis pl-kpis">${[['Piezas vencidas', T.n, ''], ['Publicadas a tiempo', T.ok, COMP.cumplido[1]], ['Atrasadas', T.late, COMP.atrasado[1]], ['No publicadas', T.no, COMP.no_cumplido[1]]].map(([l, v, c]) => `<div class="card kpi"><div class="kpi-l">${l}</div><div class="kpi-v" style="${c ? `color:${c}` : ''}">${v}</div></div>`).join('')}
    <div class="card kpi"><div class="kpi-l">Cumplimiento</div><div class="kpi-v" style="color:${T.light[1]}">${pctTxt(T.pct)}</div><div class="small muted">Puntualidad ${pctTxt(T.punt)}</div></div></div>
    ${T.n === 0 ? `<div class="card dcard"><p class="muted">En ${monthLabel(ym)} no hay piezas con fecha vencida que estuvieran planificadas (las ideas no cuentan como compromiso).</p></div>` : ''}
    ${isStaff ? `<div class="pl-stack">${table('Por creador', (r) => r.creator_id, (k) => crName(s, k))}${table('Por facultad', (r) => r.unit_id || s.accounts.find((a) => a.id === r.account_id)?.unit_id, (k) => unitName(s, k) || 'Sin facultad')}</div>` : ''}
    <div class="card dcard" style="margin-bottom:14px"><h3>Mes a mes</h3>${historyTable(s, (r) => keepIds.has(r.id))}<p class="small muted">Con los filtros elegidos. Muestra cada plan tal como está hoy; los ajustes posteriores quedan en el historial de cada pieza.</p></div>
    <div class="pl-stack" style="margin-top:14px">${typeTbl}${topicsIn.length ? table('Por categoría (tema)', (r) => r.topic || '', (k) => k || 'Sin categoría') : ''}</div>
    <div class="card dcard" style="margin-top:14px"><h3>Lo que no se cumplió <span class="muted">(${fails.length})</span></h3>
      ${fails.map((r) => { const c = comp.get(r.id); const cc = COMP[c.k];
        return pieceRow(s, r, `<span class="pl-cs" style="--cc:${cc[1]}">${cc[0]}${c.k === 'atrasado' ? ` · ${c.late} día${c.late > 1 ? 's' : ''} tarde` : ''}${c.fmtOk === false ? ` · salió como ${esc(FORMATS[c.post.format] || c.post.format)}` : ''}</span>${isStaff ? `<span class="small muted">${esc(crName(s, r.creator_id))}</span>` : ''}${c.post?.url && /^https?:\/\//.test(c.post.url) ? `<a href="${esc(c.post.url)}" target="_blank" rel="noopener" class="small">ver post ↗</a>` : ''}`); }).join('') || '<p class="muted small">Todo lo vencido se publicó a tiempo.</p>'}</div>
    <p class="small muted">Cómo se calcula: cada pieza con fecha pasada se busca entre las publicaciones sincronizadas de la misma cuenta. Cuenta todo lo planificado con fecha en el calendario. A tiempo = publicada el día planeado o un día antes; atrasada = de 1 a 7 días después; no publicada = nada en esa ventana. Si se publicó en otra cuenta o fuera de la ventana, no se detecta.${pend ? ` ${pend} pieza${pend > 1 ? 's' : ''} de ayer u hoy esperan la próxima sincronización.` : ''}</p>`;
}

/** Formulario de una pieza, con el flujo de revisión según el rol. */
/** Multicuenta: casillas con las demás cuentas donde sale la misma publicación. */
function multiHtml(accs, mainId, extra) {
  const u = accs.find((a) => a.id === mainId)?.unit_id; const first = (a) => (extra.includes(a.id) ? 0 : u && a.unit_id === u ? 1 : 2);
  const xs = accs.filter((a) => a.id !== mainId).sort((a, b) => first(a) - first(b)); if (!xs.length) return '<div class="ml-box pl-wide" hidden></div>';
  return `<details class="ml-box pl-wide" ${extra.length ? 'open' : ''}><summary>Publicar también en otra cuenta</summary><div>
    ${xs.map((a) => `<label class="ml-i"><input type="checkbox" data-multi="${esc(a.id)}" ${extra.includes(a.id) ? 'checked' : ''}><i class="dot" style="background:${PLAT_COLOR[a.platform]}"></i>${esc(accLabel(a))}</label>`).join('')}</div></details>`;
}
const readMulti = (f) => [...f.querySelectorAll('[data-multi]:checked')].map((c) => c.dataset.multi);

/** Alta rápida (pensada para el creador): día ya elegido, pocos campos, sin hora. Permite apilar varias piezas el mismo día. */
function quickAdd(ctx, date, extra = {}) {
  if (date < today()) { toast('Ese día ya pasó. Elija hoy o una fecha futura.'); return; }
  const s = ctx.state, L = ctx.local;
  const accs = myAccounts(ctx).filter((a) => !L.plUnit || a.unit_id === L.plUnit);
  const cr = extra.creator_id ?? (isStaffUser() ? L.plCr || '' : store.user.creator_id || '');
  const fmts = ['reel', 'carrusel', 'historia', 'imagen', 'video', 'tiktok'];
  let f0 = { extra: [], format: 'reel', topic: '', account_id: L.plAcc || (accs.length === 1 ? accs[0].id : '') };
  let dirty = false;
  const m = modal('', { guard: () => !dirty || confirm('Tiene una pieza sin guardar. ¿Salir sin guardar?') });
  const [y, mo, d] = date.split('-').map(Number);
  const draw = () => {
    const dayRows = planned(ctx).filter((r) => r.planned_date === date && (!cr || r.creator_id === cr));
    const used = [...new Set([...(briefOf(s, cr, date.slice(0, 7))?.pillars || []).map((p) => p.name), ...(s.content_plan || []).filter((r) => !cr || r.creator_id === cr).map((r) => r.topic)].filter(Boolean))].slice(0, 10);
    m.el.innerHTML = `<div class="modal-head"><h2>${WEEKDAYS[weekdayOf(date)]} ${d} de ${MONTHS[mo - 1]}</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
      ${dayRows.length ? `<div class="qa-day"><div class="small muted">Ya en este día</div>${collapse(dayRows).map((r) => `<div class="qa-item" data-qopen="${esc(r.id)}" role="button" tabindex="0"><b>${esc(FORMATS[r.format] || '')}</b> “${esc(r.title)}”${r.topic ? ` <span class="pill">${esc(r.topic)}</span>` : ''}</div>`).join('')}</div>` : ''}
      <form class="qa-form" id="qaForm">
        ${accs.length > 1 ? `${platformChips(accs)}<label>Cuenta <select class="input" name="account_id" required><option value="">Elegir…</option>${accs.map((a) => `<option value="${esc(a.id)}" ${f0.account_id === a.id ? 'selected' : ''}>${esc(accLabel(a))}</option>`).join('')}</select></label>${multiHtml(accs, f0.account_id, f0.extra)}` : ''}
        <label><span>Pilar <span class="muted small">(opcional)</span></span><input class="input" name="topic" maxlength="60" value="${esc(f0.topic)}" placeholder="Escriba el pilar, ej.: Vida universitaria">
          ${used.length ? `<span class="qa-chips">${used.map((t) => `<button type="button" class="pill ${f0.topic === t ? 'p-hi' : ''}" data-qtopic="${esc(t)}">${esc(t)}</button>`).join('')}</span>` : ''}</label>
        <div><div class="qa-lab">Formato</div><span class="qa-chips">${fmts.map((k) => `<button type="button" class="pill ${f0.format === k ? 'p-hi' : ''}" data-qfmt="${k}">${fcode(k)} ${FORMATS[k]}</button>`).join('')}</span></div>
        <label>Título del post <input class="input" name="title" required maxlength="140" placeholder="Ej.: ¿Por qué deberías estudiar…?"></label>
        <label><span>Objetivo <span class="muted small">(opcional)</span></span><input class="input" name="objective" maxlength="160" placeholder="Ej.: Generar guardados, informar, generar interacción"></label>
        <label>Idea de contenido <textarea class="input" name="idea" rows="3" placeholder="De qué trata la pieza, en una o dos frases."></textarea></label>
        <label><span>Guion <span class="muted small">(opcional)</span></span><textarea class="input" name="script" rows="4" placeholder="Hook, desarrollo, cierre… o Slide 1, Slide 2… Una línea por parte."></textarea></label>
        <label><span>Copy <span class="muted small">(opcional)</span></span><textarea class="input" name="copy" rows="2" placeholder="Texto que acompaña la publicación"></textarea></label>
        <div class="row qa-actions"><button type="button" class="btn ghost" id="qaMore" title="Archivo, hora, embudo, estado y más">${canPublish() ? 'Subir arte y elegir hora' : 'Más opciones'}</button><span style="flex:1"></span>
          <button type="button" class="btn" id="qaAnother">Guardar y agregar otra este día</button><button class="btn primary" type="submit">Guardar</button></div>
      </form>`;
    const f = m.el.querySelector('#qaForm');
    m.el.querySelectorAll('[data-qtopic]').forEach((b) => b.addEventListener('click', () => { f.topic.value = b.dataset.qtopic; m.el.querySelectorAll('[data-qtopic]').forEach((x) => x.classList.toggle('p-hi', x === b)); }));
    m.el.querySelectorAll('[data-qfmt]').forEach((b) => b.addEventListener('click', () => { f0.format = b.dataset.qfmt; m.el.querySelectorAll('[data-qfmt]').forEach((x) => x.classList.toggle('p-hi', x === b)); }));
    f.addEventListener('input', () => { dirty = true; });
    bindPlatforms(f, ctx, () => f0.format, (k) => f.querySelector(`[data-qfmt="${k}"]`)?.click());
    f.account_id?.addEventListener('change', () => { f0.extra = readMulti(f); f0.account_id = f.account_id.value; f.querySelector('.ml-box').outerHTML = multiHtml(accs, f0.account_id, f0.extra); });
    m.el.querySelectorAll('[data-qopen]').forEach((b) => b.addEventListener('click', () => { const r = (s.content_plan || []).find((x) => x.id === b.dataset.qopen); if (r) { dirty = false; m.close(); openEditor(ctx, r); } }));
    const row = () => {
      const acc = s.accounts.find((a) => a.id === (f.account_id ? f.account_id.value : f0.account_id));
      return { title: f.title.value.trim(), topic: f.topic.value.trim() || null, objective: f.objective.value.trim() || null, idea: f.idea.value.trim() || null, script: f.script.value.trim() || null, copy: f.copy.value.trim() || null, format: f0.format, planned_date: date, planned_time: null,
        account_id: acc?.id || '', platform: acc?.platform || '', unit_id: acc?.unit_id || null, status: 'idea', creator_id: cr || null, calendar: L.plCal || '' };
    };
    const save = async () => {
      if (!f.reportValidity()) return null;
      const r = row(); if (!r.account_id) { toast(accs.length ? 'Elija la cuenta' : 'No tiene cuentas asignadas: pida a marketing que le asigne una'); return null; }
      try { const extra = readMulti(f); const { id, failed } = await store.savePlanMulti(r, extra); if (failed.length) toast('Guardada, pero no en todas las cuentas. ' + failed.join(' · ')); dirty = false; f0 = { ...f0, extra, topic: r.topic || '', account_id: r.account_id }; L.plMonth = date.slice(0, 7); return id; } catch (err) { toast('No se pudo guardar: ' + err.message); return null; }
    };
    f.addEventListener('submit', async (e) => { e.preventDefault(); const id = await save(); if (id) { toast('Guardado'); m.close(); ctx.rerender(); afterSave(ctx, id, { isNew: true }); } });
    m.el.querySelector('#qaAnother').onclick = async () => { if (await save()) { toast('Guardado. Agregue la siguiente.'); ctx.rerender(); draw(); m.el.querySelector('[name=title]')?.focus(); } };
    m.el.querySelector('#qaMore').onclick = () => { const r = row(); dirty = false; m.close(); openEditor(ctx, { ...r, topic: r.topic || '', objective: r.objective || '', idea: r.idea || '', script: r.script || '', copy: r.copy || '', planned_time: '', _extra: readMulti(f) }); };
    setTimeout(() => m.el.querySelector('[name=title]')?.focus(), 30);
  };
  draw();
}

const files = (r) => (r.media || []).map((x) => x.path).join();
function openEditor(ctx, r0) {
  const s = ctx.state, L = ctx.local;
  const accs = myAccounts(ctx);
  const isNew = !r0.id;
  const r = { status: 'idea', platform: '', format: 'reel', planned_time: '', title: '', topic: '', objective: '', idea: '', copy: '', script: '', funnel_stage: '', account_id: L.plAcc || (accs.length === 1 ? accs[0].id : ''), creator_id: store.user.creator_id || '', ...r0 };
  const sib0 = isNew ? [] : siblings(s.content_plan || [], r0).filter((x) => x.id !== r0.id);
  let extra = r._extra || sib0.map((x) => x.account_id); delete r._extra;
  const orig = { ...r };
  if (!r.platform && r.account_id) r.platform = s.accounts.find((a) => a.id === r.account_id)?.platform || '';
  const isStaff = isStaffUser();
  const locked = false; // La aprobación es presencial: editar una pieza aprobada no la devuelve a ninguna bandeja.
  const stOpts = isStaff ? [...new Set(['idea', 'borrador', 'aprobado', 'publicado', orig.status])] : [...new Set(['idea', 'borrador', orig.status])];
  let dirty = false;
  const m = modal('', { wide: true, guard: () => !dirty || confirm('Tiene cambios sin guardar en esta pieza. ¿Salir sin guardar?') });
  m.el.addEventListener('input', (e) => { if (e.target.closest('#plForm')) dirty = true; });
  m.el.addEventListener('change', (e) => { if (e.target.closest('#plForm')) dirty = true; });
  const comp = !isNew ? compliance(s, [orig]).get(orig.id) : null;
  const draw = () => {
    const a = s.accounts.find((x) => x.id === r.account_id);
    const b = a ? bestHours(ctx, a.id, r.format) : null;
    const maxOf = () => Math.min(...[r.platform, ...extra.map((id) => s.accounts.find((x) => x.id === id)?.platform)].map((p) => COPY_MAX[p] || 2200)); const max = maxOf();
    const st = STATUS[orig.status] || STATUS.idea;
    const send = false; const canProg = canPublish() && store.canAutomate() && orig.status !== 'publicado';
    const cc = comp && COMP[comp.k];
    m.el.innerHTML = `<div class="modal-head"><h2>${isNew ? 'Nueva pieza' : 'Editar pieza'} ${!isNew ? `<span class="pl-st" style="--sc:${st[1]}">${st[0]}</span>` : ''}</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    ${!isNew ? (() => { const lt = lastTouch(s, [orig]); return lt ? `<p class="small muted pl-lastmod">Última modificación: ${when(lt.at)}${lt.by ? ` por ${esc(lt.by)}` : ''}${orig.created_by_name ? ` · creada por ${esc(orig.created_by_name)}` : ''}</p>` : ''; })() : ''}
    ${reviewBox(orig)}
    ${locked ? '<div class="pl-note"><b>Esta pieza ya está aprobada.</b><p>Puede ajustarla, pero si cambia el contenido vuelve a revisión de marketing.</p></div>' : ''}
    ${cc && comp.k !== 'programado' ? `<div class="pl-note" style="border-color:${cc[1]}"><b style="color:${cc[1]}">${cc[0]}${comp.k === 'atrasado' ? ` · ${comp.late} día${comp.late > 1 ? 's' : ''} tarde` : ''}</b>${comp.post ? `<p>Publicación encontrada: ${dshort(comp.post.published_at)} ${esc(comp.post.published_time || '')}${comp.hourDiff ? ` (${comp.hourDiff > 0 ? '+' : ''}${comp.hourDiff} h frente a lo planeado)` : ''} · ${esc((comp.post.title || '').slice(0, 80))} ${comp.post.url && /^https?:\/\//.test(comp.post.url) ? `<a href="${esc(comp.post.url)}" target="_blank" rel="noopener">ver ↗</a>` : ''}</p>` : ''}</div>` : ''}
    <form class="pl-form" id="plForm">
      <label class="pl-wide"><span class="ed-l">${ICONS.flag} Título <i>interno</i></span><input class="input ed-t" name="title" required maxlength="140" value="${esc(r.title)}" placeholder="Ej.: Un día en el laboratorio"></label>
      <div class="pl-wide" id="plWho"></div>
      ${platformChips(accs)}
      <label>Cuenta <select class="input" name="account_id" required><option value="">Elegir…</option>${s.units.filter((u) => accs.some((x) => x.unit_id === u.id)).map((u) => `<optgroup label="${esc(unitName(s, u.id))}">${accs.filter((x) => x.unit_id === u.id).map((x) => `<option value="${esc(x.id)}" ${r.account_id === x.id ? 'selected' : ''}>${esc(accLabel(x))}</option>`).join('')}</optgroup>`).join('')}${accs.filter((x) => !x.unit_id).map((x) => `<option value="${esc(x.id)}" ${r.account_id === x.id ? 'selected' : ''}>${esc(accLabel(x))}</option>`).join('')}</select></label>
      <label>Tipo <select class="input" name="format">${Object.entries(FORMATS).map(([k, l]) => `<option value="${k}" ${r.format === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${multiHtml(accs, r.account_id, extra)}
      <div class="pl-wide ed-2"><div id="plArt"></div><div class="ed-c">
        <label><span class="ed-l">${ICONS.file} Copy <i><span id="plCount">${(r.copy || '').length}</span>/<span id="plMax">${max}</span></i></span><textarea class="input" name="copy" rows="7" maxlength="${max}" placeholder="${r.format === 'historia' ? 'Las historias salen sin copy' : 'Se publica tal cual lo escriba aquí'}">
${esc(r.copy || '')}</textarea></label>
        <div class="ed-dt"><label><span class="ed-l">${ICONS.calendar} Día</span><input class="input" type="date" name="planned_date" required value="${esc(r.planned_date || '')}"></label>
        <label><span class="ed-l">${ICONS.clock} Hora</span><span class="ed-h"><select class="input" id="plH" aria-label="Hora"></select><select class="input" id="plM" aria-label="Minutos"></select></span><input type="hidden" name="planned_time" value="${esc(r.planned_time || '')}"></label></div>
        ${b && b.hours.length ? `<span class="pl-hint" title="Horas con mejor resultado en esta cuenta">Mejores: ${b.hours.map((h) => `<button type="button" class="pill p-hi" data-hour="${pad(h.h)}:00">${pad(h.h)}:00</button>`).join(' ')}</span>` : ''}<p class="pb-no" id="plPast" role="alert"></p>
        <label><span class="ed-l">${ICONS.tag} Pilar</span><input class="input" name="topic" list="plTopics" maxlength="60" value="${esc(r.topic || '')}" placeholder="Elegir o escribir…"><datalist id="plTopics">${topicsOf(s).map((t) => `<option value="${esc(t)}">`).join('')}</datalist>${(() => { const bp = (briefOf(s, r.creator_id || store.user.creator_id || '', (r.planned_date || '').slice(0, 7))?.pillars || PILLARS_DEFAULT).map((p) => p.name); return `<span class="pl-hint">${bp.map((n) => `<button type="button" class="pill ${r.topic === n ? 'p-hi' : ''}" data-pillar="${esc(n)}">${esc(n)}</button>`).join(' ')}</span>`; })()}</label></div></div>
      <details class="pl-wide ed-more"><summary>Más datos internos</summary><div class="pl-form">
      <label>Embudo <select class="input" name="funnel_stage"><option value="">Sin definir</option>${Object.entries(FUNNEL).map(([k, l]) => `<option value="${k}" ${r.funnel_stage === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Estado <select class="input" name="status" ${!isStaff && !['idea', 'borrador'].includes(orig.status) ? 'disabled' : ''}>${stOpts.map((k) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${STATUS[k][0]}</option>`).join('')}</select></label>
      ${isStaff ? `<label>Creador <select class="input" name="creator_id"><option value="">Sin asignar</option>${s.creators.map((c) => `<option value="${esc(c.id)}" ${r.creator_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
      <label class="pl-wide">Objetivo <input class="input" name="objective" maxlength="160" value="${esc(r.objective || '')}" placeholder="Ej.: Generar guardados"></label>
      <label class="pl-wide">Idea <textarea class="input" name="idea" rows="2" placeholder="De qué trata">${esc(r.idea || '')}</textarea></label>
      <label class="pl-wide">Guion <textarea class="input" name="script" rows="5" placeholder="Escenas, texto en pantalla, audio">${esc(r.script || '')}</textarea>
        <span class="pl-hint"><button type="button" class="btn ghost sm" id="plTpl">Usar plantilla</button></span></label>
      ${!isNew && history(s, orig.id).length ? `<div class="pl-wide"><div class="small muted" style="font-weight:600">Historial</div>${histHtml(s, orig.id)}</div>` : ''}</div></details>
      <div class="pl-wide" id="plPub"></div>
      <div class="pl-wide row pl-actions pl-sticky">${!isNew ? '<button type="button" class="btn ghost danger" id="plDel">Eliminar</button>' : ''}<span style="flex:1"></span><button type="button" class="btn" data-close>Cancelar</button>
        <button class="btn primary" type="submit">Guardar</button>
        ${send ? `<button type="button" class="btn primary" id="plSend">${orig.status === 'cambios' ? 'Guardar y reenviar a revisión' : 'Guardar y enviar a revisión'}</button>` : ''}</div>
    </form>`;
    const f = m.el.querySelector('#plForm');
    const cur = () => ({ ...r, ...Object.fromEntries(new FormData(f)), platform: s.accounts.find((x) => x.id === f.account_id.value)?.platform || r.platform });
    mountPublish(m.el.querySelector('#plPub'), { r, form: f, turnOn: canProg ? () => turnOn() : null, remind: canProg && canRemind() ? (...a) => remind(...a) : null, art: m.el.querySelector('#plArt'), now: cur, redraw: () => { if (m.el.isConnected) { sync(); draw(); } }, saved: () => (isNew ? null : (ctx.state.content_plan || []).find((x) => x.id === orig.id)), isDirty: () => dirty, touch: () => { dirty = true; } });
    const sync = () => { extra = readMulti(f).filter((id) => id !== f.account_id.value); const fd = new FormData(f); for (const [k, v] of fd.entries()) r[k] = v; r.platform = s.accounts.find((x) => x.id === r.account_id)?.platform || r.platform; };
    // El post en cada cuenta elegida, tal como está el formulario.
    const drafted = () => { const x = cur(); const all = [x, ...readMulti(f).filter((id) => id !== x.account_id).map((id) => { const a = s.accounts.find((y) => y.id === id); return { ...x, id: sib0.find((y) => y.account_id === id)?.id, account_id: id, platform: a.platform, format: formatFor(a.platform, x.format) }; })]; return all; };
    const who = () => { m.el.querySelector('#plWho').innerHTML = f.account_id.value ? whoHtml(drafted()) : '<p class="small pb-no">Elija la cuenta.</p>'; };
    who(); f.addEventListener('change', who);
    // El reloj solo ofrece desde 5 minutos en adelante. Una pieza vieja conserva su fecha mientras no se la cambie.
    const [hh, mm] = [m.el.querySelector('#plH'), m.el.querySelector('#plM')]; const h12 = (h) => `${+h % 12 || 12} ${+h < 12 ? 'a. m.' : 'p. m.'}`;
    const times = () => {
      const t0 = firstSlot(); const kept = !isNew && f.planned_date.value === orig.planned_date; const old = kept && orig.planned_date < t0.date;
      f.planned_date.min = old ? orig.planned_date : t0.date;
      if (!old && f.planned_date.value && f.planned_date.value < t0.date) { f.planned_date.value = t0.date; toast('Ese día ya pasó. Puse el primero disponible.'); }
      const d = f.planned_date.value || t0.date; const [ch, cm] = (f.planned_time.value || ':').split(':'); const own = kept && f.planned_time.value === (orig.planned_time || '') ? [ch, cm] : null;
      const hs = slots(d).hours; if (own?.[0] && !hs.includes(ch)) hs.unshift(ch); const h = hs.includes(ch) ? ch : '';
      const ms = h ? slots(d, h).minutes : []; if (own?.[1] && !ms.includes(cm)) ms.unshift(cm); const mi = h && (ms.includes(cm) ? cm : ms[0] || '');
      hh.innerHTML = `<option value="">Hora</option>${hs.map((x) => `<option value="${x}" ${x === h ? 'selected' : ''}>${h12(x)}</option>`).join('')}`;
      mm.innerHTML = h ? ms.map((x) => `<option value="${x}" ${x === mi ? 'selected' : ''}>:${x}</option>`).join('') : '<option value="">Min</option>'; mm.disabled = !h;
      f.planned_time.value = h && mi ? `${h}:${mi}` : '';
      m.el.querySelectorAll('[data-hour]').forEach((bt) => { bt.disabled = !slots(d, bt.dataset.hour.slice(0, 2)).minutes.includes('00'); });
      const gone = f.planned_time.value && planInstant({ planned_date: d, planned_time: f.planned_time.value }) < new Date(); m.el.querySelector('#plPast').textContent = gone ? 'Ese momento ya pasó. Elija otro para automatizar.' : '';
    };
    const pick = () => { f.planned_time.value = hh.value ? `${hh.value}:${mm.value || '00'}` : ''; times(); };
    times(); f.planned_date.addEventListener('change', times); hh.addEventListener('change', pick); mm.addEventListener('change', pick);
    bindPlatforms(f, ctx, () => f.format.value, (k) => { f.format.value = k; });
    f.account_id.addEventListener('change', () => { sync(); draw(); });
    f.format.addEventListener('change', () => { sync(); draw(); });
    f.querySelector('.ml-box').addEventListener('change', () => { sync(); f.copy.maxLength = maxOf(); m.el.querySelector('#plMax').textContent = maxOf(); });
    f.copy.addEventListener('input', () => { m.el.querySelector('#plCount').textContent = f.copy.value.length; });
    m.el.querySelectorAll('[data-hour]').forEach((bt) => bt.addEventListener('click', () => { f.planned_time.value = bt.dataset.hour; dirty = true; times(); f.dispatchEvent(new Event('change')); }));
    m.el.querySelectorAll('[data-pillar]').forEach((bt) => bt.addEventListener('click', () => { f.topic.value = bt.dataset.pillar; dirty = true; m.el.querySelectorAll('[data-pillar]').forEach((x) => x.classList.toggle('p-hi', x === bt)); }));
    m.el.querySelector('#plTpl')?.addEventListener('click', () => { f.script.value = (f.script.value ? f.script.value + '\n\n' : '') + GUION.replace(/\n\n/g, '\n'); f.script.focus(); });
    m.el.querySelector('#plDel')?.addEventListener('click', async () => {
      if (!(await confirmBox('Eliminar pieza', `Se eliminará "${esc(r.title)}" de la planificación${sib0.length ? ` en sus <b>${sib0.length + 1} cuentas</b>. Para quitarla de una sola, cancele y desmarque esa cuenta` : ''}. No afecta publicaciones ni métricas.`, 'Eliminar', true))) return;
      try { for (const x of [...sib0, r]) await store.deletePlan(x.id); toast('Pieza eliminada'); m.close(); ctx.rerender(); } catch (err) { toast('No se pudo eliminar: ' + err.message); }
    });
    // keep: al automatizar, las cuentas desmarcadas conservan su pieza planificada (solo no se programan).
    const save = async (keep = false) => {
      if (r._busy) { toast('Espere a que termine de subir el archivo.'); return null; }
      sync();
      if (!f.reportValidity()) return null;
      const acc = s.accounts.find((x) => x.id === r.account_id);
      if (!acc) { toast('Elija una cuenta'); return null; }
      const row = { id: r.id, title: r.title.trim(), topic: (r.topic || '').trim() || null, account_id: acc.id, platform: acc.platform, unit_id: acc.unit_id || null, format: r.format || null, planned_date: r.planned_date, planned_time: r.planned_time || null,
        funnel_stage: r.funnel_stage || null, status: (f.status.disabled ? orig.status : r.status) || 'idea', copy: r.copy || null, script: r.script || null, objective: (r.objective || '').trim() || null, idea: (r.idea || '').trim() || null, creator_id: (isStaff ? r.creator_id : (orig.creator_id || store.user.creator_id)) || null, calendar: r.calendar ?? (L.plCal || ''), ...(canPublish() ? { media: r.media || [] } : {}), ...(canPublish() && store.planHas('audio') ? { audio: r.audio || null } : {}) };
      const changed = !isNew && CONTENT.filter((k) => String(row[k] ?? '') !== String(orig[k] ?? ''));
      if (locked && changed.length) { row.status = 'en_revision'; row.submitted_at = new Date().toISOString(); }
      if (!row.id) delete row.id;
      const gone = sib0.filter((x) => !extra.includes(x.account_id) && x.account_id !== row.account_id);
      if (gone.length && !keep && !(await confirmBox('¿Quitar esta cuenta?', `Desmarcó <b>${esc(accTxt(s, { _rows: gone }))}</b>. Si continúa, la pieza se borra del calendario de esa cuenta. En las demás sigue igual.`, 'Sí, quitar'))) return null;
      if ((row.copy || '').length > maxOf()) toast(`El copy supera los ${maxOf()} caracteres que admite una de las cuentas elegidas.`);
      try {
        const { id, failed } = await store.savePlanMulti(row, keep ? [...extra, ...gone.map((x) => x.account_id)] : extra); if (failed.length) toast('Guardada, pero no en todas las cuentas. ' + failed.join(' · '));
        if (!isNew) {
          if (locked && changed.length) await store.planEvent(id, 'enviado', 'Modificó una pieza aprobada').catch(() => {});
          else if (isStaff && row.status !== orig.status && ['aprobado', 'cambios', 'en_revision'].includes(row.status)) await store.planEvent(id, { aprobado: 'aprobado', cambios: 'cambios', en_revision: 'enviado' }[row.status]).catch(() => {});
          else if (changed.length) await store.planEvent(id, 'editado', changed.map((k) => ({ title: 'título', topic: 'categoría', account_id: 'cuenta', format: 'formato', planned_date: 'fecha', planned_time: 'hora', copy: 'copy', script: 'guion', funnel_stage: 'embudo', objective: 'objetivo', idea: 'idea' }[k])).join(', ')).catch(() => {});
        }
        ctx.local.plMonth = row.planned_date.slice(0, 7);
        if (locked && changed.length) toast('Guardado. Volvió a revisión de marketing.');
        dirty = false; return id;
      } catch (err) { toast('No se pudo guardar: ' + err.message); return null; }
    };
    f.addEventListener('submit', async (e) => { e.preventDefault(); const id = await save(); if (id) { toast('Guardado'); m.close(); ctx.rerender(); afterSave(ctx, id, { isNew, approved: orig.status !== 'aprobado', art: files(r) !== files(orig) }); } });
    // Interruptor "Con música": guarda la pieza y a su hora avisa al celular en vez de publicarla sola.
    const remind = async (on, rows) => {
      if (!on) { if (await setReminder(rows, false)) toast('Aviso apagado', 'ok'); return; }
      times(); if (r._busy) { toast('Espere a que termine de subir el archivo.'); return; }
      if (!f.title.value.trim()) f.title.value = (f.copy.value.trim().split('\n')[0] || FORMATS[f.format.value]).slice(0, 80);
      if (!f.reportValidity()) return;
      const want = drafted().filter((x) => isAuto(x.platform)); const miss = !want.length ? ['Elija una cuenta de Instagram o Facebook.'] : [...(r.media?.length ? [] : ['Falta subir el arte o el video.']), ...(f.planned_time.value ? [] : ['Elija el día y la hora.'])];
      if (miss.length) { toast(miss.join(' '), 'err'); return; }
      const id = await save(true); if (!id) return; m.close(); const accs2 = new Set(want.map((x) => x.account_id)); const all = store.state.content_plan; const saved = all.find((x) => x.id === id);
      if (await setReminder(siblings(all, saved).filter((x) => accs2.has(x.account_id)), true)) toast(`Le avisamos al celular el ${ecTime(planInstant(saved))}`, 'ok');
      await refreshJobs(); ctx.rerender();
    };
    // Interruptor "Automatizado": al encenderlo muestra el resumen y pregunta.
    const turnOn = async () => {
      times(); // el reloj pudo quedarse atrás mientras se llenaba la pieza
      if (r._busy) { toast('Espere a que termine de subir el archivo.'); return; }
      if (!f.title.value.trim()) f.title.value = (f.copy.value.trim().split('\n')[0] || FORMATS[f.format.value]).slice(0, 80);
      if (!f.reportValidity()) return;
      const drafts = drafted(); const miss = [...new Set(drafts.flatMap((x) => needList(x, s.accounts.find((a) => a.id === x.account_id)).filter(([, ok, why]) => !ok && why !== 'Está vacío.').map(([k, , why]) => why || k)))]; // sin copy se puede: el resumen lo advierte
      if (miss.length) { toast(miss.join(' '), 'err'); return; }
      await automate(ctx, drafts, async () => { if (isStaff) f.status.value = 'aprobado'; const id = await save(true); if (id) m.close(); return id; });
    };
    m.el.querySelector('#plWithdraw')?.addEventListener('click', async () => {
      const id = await save(); if (!id) return;
      try { await store.savePlan({ id, status: 'borrador' }); await store.planEvent(id, 'editado', 'Retiró la pieza de revisión').catch(() => {}); toast('Retirada de revisión: vuelve a En producción'); } catch (err) { toast('No se pudo: ' + err.message); }
      dirty = false; m.close(); ctx.rerender(); });
    m.el.querySelector('#plSend')?.addEventListener('click', async () => { const id = await save(); if (!id) return; try { await store.reviewPlans([id], 'enviado'); toast('Enviada a revisión'); } catch (err) { toast('No se pudo enviar: ' + err.message); } m.close(); ctx.rerender(); });
    m.el.querySelector('#plApprove')?.addEventListener('click', async () => { const id = await save(); if (!id) return; try { await store.reviewPlans([id], 'aprobado'); toast('Pieza aprobada'); } catch (err) { toast('No se pudo aprobar: ' + err.message); } m.close(); ctx.rerender(); });
    m.el.querySelector('#plAskChg')?.addEventListener('click', async () => {
      const note = await noteBox('Pedir cambios', 'Explique al creador qué debe corregir. Lo verá en la pieza y en "Mis envíos".', 'Devolver con cambios', true); if (note === null) return;
      const id = await save(); if (!id) return; try { await store.reviewPlans([id], 'cambios', note); toast('Devuelta con cambios'); } catch (err) { toast('No se pudo: ' + err.message); } m.close(); ctx.rerender(); });
  };
  draw();
}

/** Revisión del equipo: una diapositiva editable por pieza, con Aprobar / Pedir cambios. */
function reviewDeck(ctx, rows0) {
  const s = ctx.state;
  const rows = [...rows0].sort((a, b) => (a.planned_date + (a.planned_time || '')).localeCompare(b.planned_date + (b.planned_time || '')));
  const done = new Map();
  const cr = crName(s, rows[0]?.creator_id);
  const ov = document.createElement('div'); ov.className = 'pr-overlay rv-overlay';
  const slide = (r, i) => { const a = s.accounts.find((x) => x.id === r.account_id);
    return `<section class="pr-slide rv-slide" data-id="${esc(r.id)}"><div class="pr-piece">
      <div class="pr-meta"><span class="pr-n">${i + 1}/${rows.length}</span><span><i class="dot" style="background:${PLAT_COLOR[r.platform]}"></i> ${esc(PLATFORMS[r.platform] || '')} · ${esc(a?.handle || '')}</span><span class="pr-fmt" style="--fc:${FORMAT_COLOR[r.format] || '#999'}">${esc(FORMATS[r.format] || '')}</span>${r.topic ? `<span>${esc(r.topic)}</span>` : ''}${r.funnel_stage ? `<span>${esc(FUNNEL[r.funnel_stage])}</span>` : ''}<span>${esc(crName(s, r.creator_id))}</span><span class="rv-state"></span></div>
      <input class="rv-title" name="title" value="${esc(r.title)}" aria-label="Título">
      <div class="rv-when"><label>Fecha <input type="date" name="planned_date" value="${esc(r.planned_date)}"></label><label>Hora <input type="time" name="planned_time" value="${esc(r.planned_time || '')}"></label>${(() => { const b = a ? bestHours(ctx, a.id, r.format) : null; return b && b.hours.length ? `<span class="small">Sugeridas: ${b.hours.map((h) => `${pad(h.h)}:00`).join(', ')}</span>` : ''; })()}</div>
      <div class="pr-cols"><div><h3>Copy</h3><textarea name="copy" rows="9">${esc(r.copy || '')}</textarea></div><div><h3>Guion</h3><textarea name="script" rows="9">${esc(r.script || '')}</textarea></div></div>
      ${histHtml(s, r.id, 3)}
      <div class="rv-acts"><input class="rv-note" name="note" placeholder="Observación para el creador (obligatoria si pide cambios)" value=""><button class="btn" data-rv="cambios">Pedir cambios</button><button class="btn primary" data-rv="aprobado">Aprobar ✓</button></div>
    </div></section>`; };
  ov.innerHTML = `<div class="pr-bar"><b>Revisión · ${esc(cr)}</b><span class="rv-prog small"></span><span style="flex:1"></span><button class="btn sm" data-prp>‹</button><span class="pr-pos"></span><button class="btn sm" data-prn>›</button><button class="btn sm" data-rvall>Aprobar las restantes</button><button class="btn sm" data-doc>Documento</button><button class="btn sm" data-prx>Cerrar</button></div><div class="pr-deck rv-deck">${rows.map(slide).join('')}</div>`;
  document.body.appendChild(ov); document.body.classList.add('presenting');
  const all = [...ov.querySelectorAll('.pr-slide')]; let i = 0;
  const show = () => { all.forEach((sl, k) => sl.classList.toggle('on', k === i)); ov.querySelector('.pr-pos').textContent = `${i + 1} / ${all.length}`;
    ov.querySelector('.rv-prog').textContent = `· ${done.size} de ${rows.length} decididas`;
    all.forEach((sl) => { const d = done.get(sl.dataset.id); sl.querySelector('.rv-state').innerHTML = d ? `<b class="pl-st" style="--sc:${STATUS[d][1]}">${STATUS[d][0]}</b>` : ''; }); };
  const close = () => { ov.remove(); document.body.classList.remove('presenting'); document.removeEventListener('keydown', key); ctx.rerender(); };
  const key = (e) => { if (e.target.closest('input,textarea')) return; if (e.key === 'ArrowRight') { i = Math.min(all.length - 1, i + 1); show(); } else if (e.key === 'ArrowLeft') { i = Math.max(0, i - 1); show(); } else if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  const decide = async (sl, action) => {
    const id = sl.dataset.id; const r = rows.find((x) => x.id === id);
    const v = (n) => sl.querySelector(`[name=${n}]`).value; const note = v('note').trim();
    if (action === 'cambios' && !note) { const n = sl.querySelector('.rv-note'); n.classList.add('err'); n.focus(); toast('Escriba qué debe cambiar el creador'); return false; }
    const patch = { title: v('title').trim() || r.title, planned_date: v('planned_date') || r.planned_date, planned_time: v('planned_time') || null, copy: v('copy') || null, script: v('script') || null };
    const changed = Object.keys(patch).filter((k) => String(patch[k] ?? '') !== String(r[k] ?? ''));
    try {
      if (changed.length) { await store.savePlan({ id, ...patch }); await store.planEvent(id, 'editado', changed.map((k) => ({ title: 'título', planned_date: 'fecha', planned_time: 'hora', copy: 'copy', script: 'guion' }[k])).join(', ')).catch(() => {}); Object.assign(r, patch); }
      await store.reviewPlans([id], action, note || null); done.set(id, action); return true;
    } catch (err) { toast('No se pudo guardar: ' + err.message); return false; }
  };
  ov.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-rv]'); if (b) { b.disabled = true; const ok = await decide(b.closest('.rv-slide'), b.dataset.rv); b.disabled = false; if (ok) { toast(b.dataset.rv === 'aprobado' ? 'Aprobada' : 'Devuelta con cambios'); const nx = all.findIndex((sl, k) => k > i && !done.has(sl.dataset.id)); if (nx >= 0) i = nx; show(); if (done.size === rows.length) toast('Revisión completa'); } return; }
    if (e.target.closest('[data-prp]')) { i = Math.max(0, i - 1); show(); }
    else if (e.target.closest('[data-prn]')) { i = Math.min(all.length - 1, i + 1); show(); }
    else if (e.target.closest('[data-prx]')) close();
    else if (e.target.closest('[data-doc]')) approvalDoc(ctx, rows);
    else if (e.target.closest('[data-rvall]')) {
      const rest = all.filter((sl) => !done.has(sl.dataset.id)); if (!rest.length) { toast('No quedan piezas por decidir'); return; }
      if (!(await confirmBox('Aprobar las restantes', `Se aprobarán ${rest.length} piezas con las ediciones que haya hecho en pantalla.`, 'Aprobar'))) return;
      for (const sl of rest) await decide(sl, 'aprobado');
      toast('Revisión completa'); show();
    }
  });
  show();
}

/** Documento para aprobar (imprimible / PDF): calendario, copys, guiones y firmas. */
function approvalDoc(ctx, rows0) {
  const s = ctx.state;
  const rows = collapse([...rows0].sort(byPlan));
  if (!rows.length) { toast('No hay piezas para el documento'); return; }
  const crs = [...new Set(rows.map((r) => crName(s, r.creator_id)))];
  const units = [...new Set(rows.map((r) => unitName(s, r.unit_id || s.accounts.find((a) => a.id === r.account_id)?.unit_id)).filter(Boolean))];
  const months = [...new Set(rows.map((r) => monthLabel(r.planned_date.slice(0, 7))))];
  const dfmt = (d) => `${WEEKDAYS[weekdayOf(d)]} ${Number(d.slice(8, 10))}/${d.slice(5, 7)}`;
  const ov = document.createElement('div'); ov.className = 'pd-overlay';
  ov.innerHTML = `<div class="pd-bar"><b>Documento para aprobar</b><span style="flex:1"></span><span class="small">Use "Guardar como PDF" en el diálogo de impresión.</span><button class="btn primary sm" data-print>Imprimir / PDF</button><button class="btn sm" data-x>Cerrar</button></div>
  <div class="pd-doc">
    <header class="pd-head"><div><p class="pd-k">Universidad UTE · Plan de contenido</p><h1>${esc(units.join(', ') || 'Plan de contenido')}</h1><p>${esc(months.join(', '))} · Creador${crs.length > 1 ? 'es' : ''}: ${esc(crs.join(', '))}</p></div>
      <div class="pd-meta">Generado ${when(new Date().toISOString())}<br>por ${esc(store.user.name || '')}<br>${rows.length} piezas</div></header>
    ${(() => { const crIds = [...new Set(rows.map((r) => r.creator_id || ''))]; const yms = [...new Set(rows.map((r) => r.planned_date.slice(0, 7)))];
      const b = crIds.length === 1 && yms.length === 1 ? briefOf(s, crIds[0], yms[0]) : null; if (!b) return '';
      return `<div class="pd-brief">${b.objectives?.length ? `<div><h3>Objetivos</h3>${b.objectives.map((o) => `<p><b>${esc(o.title)}</b>${o.text ? `<br>${esc(o.text)}` : ''}</p>`).join('')}</div>` : ''}
        <div>${b.stage ? `<h3>Etapa actual</h3><p><b>${esc(STAGE_TXT[b.stage] || b.stage)}</b></p>${(b.stage_focus || []).map((f) => `<p><b>${esc(f.title)}:</b> ${esc(f.text)}</p>`).join('')}` : ''}
        ${b.pillars?.length ? `<h3>Pilares</h3><p>${b.pillars.map((p) => `${esc(p.name)}${p.text ? ` (${esc(p.text)})` : ''} — ${rows.filter((r) => (r.topic || '').toLowerCase() === p.name.toLowerCase()).length} piezas`).join('<br>')}</p>` : ''}
        ${b.kpis?.length ? `<h3>KPIs</h3><p>${b.kpis.map(esc).join('<br>')}</p>` : ''}</div></div>
        ${b.refs?.length ? `<div class="pd-refs"><h3>Referencias</h3>${b.refs.map((x) => `<p><b>${esc(x.pillar)}:</b> <a href="${esc(x.url)}">${esc(x.url)}</a>${x.note ? ` — ${esc(x.note)}` : ''}</p>`).join('')}</div>` : ''}`; })()}
    <table class="pd-tbl"><thead><tr><th>#</th><th>Fecha</th><th>Hora</th><th>Red · cuenta</th><th>Tipo</th><th>Categoría</th><th>Pieza</th><th>Estado</th><th>OK</th></tr></thead><tbody>
      ${rows.map((r, i) => { const a = s.accounts.find((x) => x.id === r.account_id); return `<tr><td>${i + 1}</td><td>${dfmt(r.planned_date)}</td><td>${esc(r.planned_time || '—')}</td><td>${accLines(s, r).map(esc).join('<br>')}</td><td>${esc(FORMATS[r.format] || '')}</td><td>${esc(r.topic || '—')}</td><td><b>${esc(r.title)}</b></td><td>${esc((STATUS[r.status] || STATUS.idea)[0])}</td><td class="pd-box">☐</td></tr>`; }).join('')}</tbody></table>
    ${rows.map((r, i) => { const a = s.accounts.find((x) => x.id === r.account_id); return `<section class="pd-piece"><h2>${i + 1}. ${esc(r.title)}</h2><p class="pd-sub">${dfmt(r.planned_date)}${r.planned_time ? ` · ${esc(r.planned_time)}` : ''} · ${accLines(s, r).map(esc).join(' + ')} · ${esc(FORMATS[r.format] || '')}${r.topic ? ` · ${esc(r.topic)}` : ''}${r.funnel_stage ? ` · ${esc(FUNNEL[r.funnel_stage])}` : ''}</p>
      ${r.objective || r.idea ? `<div class="pd-cols">${r.objective ? `<div><h3>Objetivo</h3><p class="pd-text">${esc(r.objective)}</p></div>` : ''}${r.idea ? `<div><h3>Idea de contenido</h3><p class="pd-text">${esc(r.idea)}</p></div>` : ''}</div>` : ''}<div class="pd-cols"><div><h3>Copy</h3><p class="pd-text">${esc(r.copy || 'Sin copy todavía.')}</p></div><div><h3>Guion</h3><p class="pd-text">${esc(r.script || 'Sin guion todavía.')}</p></div></div>
      ${r.review_note ? `<p class="pd-obs"><b>Observación de marketing:</b> ${esc(r.review_note)}</p>` : ''}<p class="pd-line">Observaciones: ______________________________________________ &nbsp; ☐ Aprobada &nbsp; ☐ Cambios</p></section>`; }).join('')}
    <footer class="pd-sign"><div><span></span>Elaborado por (creador)<br>Fecha:</div><div><span></span>Aprobado por (marketing)<br>Fecha:</div></footer>
  </div>`;
  document.body.appendChild(ov); document.body.classList.add('presenting', 'pd-on');
  const close = () => { ov.remove(); document.body.classList.remove('pd-on'); if (!document.querySelector('.pr-overlay')) document.body.classList.remove('presenting'); };
  ov.querySelector('[data-x]').onclick = close; ov.querySelector('[data-print]').onclick = () => window.print();
}

/** Modo presentación: una diapositiva por pieza, con portada y resumen. Se navega con flechas; "Imprimir / PDF" usa el navegador. */
/** Datos generales del plan del mes, como en la presentación modelo: objetivos, etapa y enfoque, pilares, KPIs y referencias. */
function openBrief(ctx, cr, ym) {
  const s = ctx.state;
  const prevYm = (() => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; })();
  const cur = briefOf(s, cr, ym); const prev = briefOf(s, cr, prevYm) || [...(s.plan_briefs || [])].filter((b) => (b.creator_id || '') === (cr || '') && b.month < ym).sort((a, b) => b.month.localeCompare(a.month))[0];
  let bDirty = false;
  let b = JSON.parse(JSON.stringify(cur || { creator_id: cr || null, month: ym, objectives: [{ title: '', text: '' }], stage: 'reconocimiento', stage_focus: [{ title: '', text: '' }], pillars: PILLARS_DEFAULT, kpis: [''], refs: [] }));
  const m = modal('', { wide: true, guard: () => !bDirty || confirm('Tiene cambios sin guardar en objetivos y pilares. ¿Salir sin guardar?') });
  m.el.addEventListener('input', () => { bDirty = true; });
  const rowsOf = (k, cols) => (b[k] || []).map((x, i) => `<div class="br-row" data-k="${k}" data-i="${i}">${cols.map(([f, ph, big]) => big ? `<textarea class="input" data-f="${f}" rows="2" placeholder="${ph}">${esc(x[f] || '')}</textarea>` : `<input class="input" data-f="${f}" placeholder="${ph}" value="${esc(x[f] || '')}">`).join('')}<button type="button" class="btn ghost sm" data-del="${k}:${i}" aria-label="Quitar">✕</button></div>`).join('');
  const draw = () => {
    m.el.innerHTML = `<div class="modal-head"><h2>Objetivos y pilares · ${monthLabel(ym)}${cr ? ` · ${esc(crName(s, cr))}` : ''}</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <p class="small muted">Lo que escriba aquí abre la presentación y el documento del plan. Las piezas se cargan en el calendario.${prev && !cur ? ` <button type="button" class="btn sm" id="brCopy">Copiar de ${monthLabel(prev.month)}</button>` : ''}</p>
    <div class="br">
      <h3>Objetivos</h3>${rowsOf('objectives', [['title', 'Objetivo (ej.: Ampliar el alcance entre los estudiantes)'], ['text', 'Cómo y en cuánto tiempo', true]])}<button type="button" class="btn ghost sm" data-add="objectives">+ Objetivo</button>
      <h3>Etapa actual del embudo</h3><select class="input" id="brStage" style="max-width:320px">${Object.entries(STAGE_TXT).map(([k, l]) => `<option value="${k}" ${b.stage === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="small muted" style="margin:6px 0 4px">Enfoque de la etapa</div>${rowsOf('stage_focus', [['title', 'Enfoque (ej.: Posicionamiento académico)'], ['text', 'Qué contenido se va a crear', true]])}<button type="button" class="btn ghost sm" data-add="stage_focus">+ Enfoque</button>
      <h3>Tipos de contenido (pilares)</h3>${rowsOf('pillars', [['name', 'Pilar (ej.: Vida universitaria)'], ['text', 'Descripción corta']])}<button type="button" class="btn ghost sm" data-add="pillars">+ Pilar</button>
      <h3>KPIs</h3>${(b.kpis || []).map((k, i) => `<div class="br-row" data-k="kpis" data-i="${i}"><input class="input" data-f="_" placeholder="Ej.: Tasa de interacción, comentarios y compartidos" value="${esc(k)}"><button type="button" class="btn ghost sm" data-del="kpis:${i}">✕</button></div>`).join('')}<button type="button" class="btn ghost sm" data-add="kpis">+ KPI</button>
      <h3>Referencias por pilar</h3><p class="small muted">Enlaces a publicaciones de ejemplo (Instagram, TikTok…).</p>${(b.refs || []).map((x, i) => `<div class="br-row" data-k="refs" data-i="${i}"><select class="input" data-f="pillar">${(b.pillars || []).map((p) => `<option ${x.pillar === p.name ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><input class="input" data-f="url" placeholder="https://…" value="${esc(x.url || '')}"><input class="input" data-f="note" placeholder="Qué tomar de esta referencia" value="${esc(x.note || '')}"><button type="button" class="btn ghost sm" data-del="refs:${i}">✕</button></div>`).join('')}<button type="button" class="btn ghost sm" data-add="refs">+ Referencia</button>
    </div>
    <div class="row" style="justify-content:flex-end;gap:8px;margin-top:16px"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="brSave">Guardar</button></div>`;
  };
  const read = () => {
    b.stage = m.el.querySelector('#brStage')?.value || b.stage;
    m.el.querySelectorAll('.br-row').forEach((row) => { const k = row.dataset.k, i = +row.dataset.i;
      if (k === 'kpis') b.kpis[i] = row.querySelector('[data-f]').value; else row.querySelectorAll('[data-f]').forEach((f) => { b[k][i][f.dataset.f] = f.value; }); });
  };
  m.el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-add]'); if (a) { read(); const k = a.dataset.add; b[k] = b[k] || []; b[k].push(k === 'kpis' ? '' : k === 'refs' ? { pillar: b.pillars?.[0]?.name || '', url: '', note: '' } : k === 'pillars' ? { name: '', text: '' } : { title: '', text: '' }); draw(); return; }
    const d = e.target.closest('[data-del]'); if (d) { read(); const [k, i] = d.dataset.del.split(':'); b[k].splice(+i, 1); draw(); return; }
    if (e.target.closest('#brCopy')) { const { id, month, created_at, updated_at, created_by, created_by_name, updated_by_name, ...rest } = prev; b = { ...JSON.parse(JSON.stringify(rest)), creator_id: cr || null, month: ym }; draw(); toast('Copiado: revise y ajuste lo que cambie este mes'); return; }
    if (e.target.closest('#brSave')) {
      read();
      const clean = { creator_id: cr || null, month: ym, stage: b.stage || null,
        objectives: b.objectives.filter((x) => x.title.trim() || x.text.trim()), stage_focus: b.stage_focus.filter((x) => x.title.trim() || x.text.trim()),
        pillars: b.pillars.filter((x) => x.name.trim()), kpis: b.kpis.map((x) => x.trim()).filter(Boolean), refs: b.refs.filter((x) => /^https?:\/\//.test(x.url.trim())).map((x) => ({ ...x, url: x.url.trim() })) };
      const bad = b.refs.filter((x) => x.url.trim() && !/^https?:\/\//.test(x.url.trim())).length;
      try { await store.saveBrief(clean); bDirty = false; toast(bad ? `Guardado. ${bad} enlace(s) no válidos se omitieron.` : 'Guardado'); m.close(); ctx.rerender(); } catch (err) { toast('No se pudo guardar: ' + err.message); }
    }
  });
  draw();
}

/** Diapositivas de los datos generales del plan (si existen). */
function briefSlides(s, b, rows) {
  if (!b) return { head: '', tail: '' };
  const sec = (kicker, body) => `<section class="pr-slide pr-b"><div>${kicker ? `<p class="pr-kicker">${kicker}</p>` : ''}${body}</div></section>`;
  const pillarN = (name) => rows.filter((r) => (r.topic || '').toLowerCase() === name.toLowerCase()).length;
  const head = [
    b.objectives?.length ? sec('', `<h1 class="pr-big">Objetivos</h1><div class="pr-objs">${b.objectives.map((o) => `<div><h3>✱ ${esc(o.title)}</h3><p>${esc(o.text)}</p></div>`).join('')}</div>`) : '',
    b.stage ? sec('Etapa actual', `<h1 class="pr-big">${esc((STAGE_TXT[b.stage] || b.stage).split(' (')[0].toUpperCase())}</h1>${b.stage_focus?.length ? `<div class="pr-cards">${b.stage_focus.map((f) => `<div><b>${esc(f.title)}</b><p>${esc(f.text)}</p></div>`).join('')}</div>` : ''}`) : '',
    b.pillars?.length ? sec('Temas / pilares', `<h1 class="pr-big">Tipos de contenido</h1><div class="pr-pills">${b.pillars.map((p) => `<div><b>${esc(p.name)}</b>${p.text ? `<span>(${esc(p.text)})</span>` : ''}<em>${pillarN(p.name)} pieza${pillarN(p.name) === 1 ? '' : 's'}</em></div>`).join('')}</div>`) : '',
    b.kpis?.length ? sec('', `<h1 class="pr-big">KPIs</h1><div class="pr-cards pr-kpis">${b.kpis.map((k) => `<div><p>${esc(k)}</p></div>`).join('')}</div>`) : '',
  ].join('');
  const byP = new Map(); for (const r of b.refs || []) { if (!byP.has(r.pillar)) byP.set(r.pillar, []); byP.get(r.pillar).push(r); }
  const tail = byP.size ? sec('Referencias', `<h1 class="pr-big">Referencias</h1><div class="pr-refs">${[...byP.entries()].map(([p, xs]) => `<div><h3>${esc(p)}</h3>${xs.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48))} ↗</a>${x.note ? `<p>${esc(x.note)}</p>` : ''}`).join('')}</div>`).join('')}</div>`) : '';
  return { head, tail };
}

const pieceTitle = (r) => `${esc(FORMATS[r.format] || '')} “${esc(r.title)}”`;
const multi = (t) => { const xs = String(t || '').split(/\n+/).map((x) => x.trim()).filter(Boolean); return xs.length > 1 ? `<ul>${xs.map((x) => `<li>${esc(x.replace(/^[•\-*·]\s*/, ''))}</li>`).join('')}</ul>` : esc(xs[0] || ''); };
const DOW = ['LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO', 'DOMINGO'];
const LOGO = 'img/logo-ute.png';
/** Encabezado de cada diapositiva: logo UTE, a qué calendario corresponde y quién lo hizo. */
const slideHead = (title, sub, crN) => `<header class="pv-hd"><img src="${LOGO}" alt="Universidad UTE"><div class="pv-hd-t"><b>${title}</b><span>${sub}</span></div>${crN ? `<div class="pv-hd-cr"><small>Creador</small><b>${esc(crN)}</b></div>` : ''}</header>`;

/** Calendario del mes: cada pieza con su código y color de formato. */
function monthGrid(s, rows, ym, head) {
  const [y, m] = ym.split('-').map(Number); const last = new Date(y, m, 0).getDate(); const first = weekdayOf(`${ym}-01`);
  const cells = []; for (let i = 0; i < first; i++) cells.push('<div class="pv-c off"></div>');
  for (let d = 1; d <= last; d++) { const key = `${ym}-${pad(d)}`; const xs = rows.filter((r) => r.planned_date === key);
    cells.push(`<div class="pv-c"><b>${pad(d)}</b>${xs.map((r) => `<span class="pv-chip" style="--fc:${FORMAT_COLOR[r.format] || '#9A948A'}">${fcode(r.format)}${esc(r.title)}</span>`).join('')}</div>`); }
  const rest = (7 - ((first + last) % 7)) % 7; for (let i = 0; i < rest; i++) cells.push('<div class="pv-c off"></div>');
  return `<section class="pr-slide pv"><div>${head}<div class="pv-head" style="justify-content:flex-end">${fmtLegend(rows, 'pv-fl')}</div>
    <div class="pv-grid">${WEEKDAYS.map((w) => `<div class="pv-h">${w}</div>`).join('')}${cells.join('')}</div></div></section>`;
}

/** Una diapositiva por semana, en tabla: Fecha · Objetivo · Formato · Idea de contenido · Guion · Copy. */
function weekSlides(s, rows, ym, headFor) {
  const [y, m] = ym.split('-').map(Number); const last = new Date(y, m, 0).getDate();
  const weeks = []; let wk = [];
  for (let d = 1; d <= last; d++) { const key = `${ym}-${pad(d)}`; wk.push(key); if (weekdayOf(key) === 6 || d === last) { weeks.push(wk); wk = []; } }
  return weeks.map((days, n) => ({ days, n: n + 1, xs: rows.filter((r) => days.includes(r.planned_date)) })).filter((w) => w.xs.length).map(({ days, n, xs }) => {
    const rng = `${+days[0].slice(8)} al ${+days.at(-1).slice(8)} de ${MONTHS[m - 1]} ${y}`;
    return `<section class="pr-slide pv pv-wk"><div>${headFor(`Semana ${n}`, rng)}${fmtLegend(xs, 'pv-fl inline')}
      <table class="pv-tab"><thead><tr><th>Fecha</th><th>Objetivo</th><th>Formato</th><th>Idea de contenido</th><th>Guion</th><th>Copy</th></tr></thead><tbody>
      ${xs.map((r) => { const a = s.accounts.find((x) => x.id === r.account_id); const [yy, mm, dd] = r.planned_date.split('-');
        return `<tr style="--fc:${FORMAT_COLOR[r.format] || '#9A948A'}"><td class="pv-date"><b>${dd}/${mm}/${yy.slice(2)}</b><span>${DOW[weekdayOf(r.planned_date)]}</span>${r.planned_time ? `<small>${esc(r.planned_time)}</small>` : ''}</td>
          <td class="pv-obj">${esc(r.objective || '') || '<i class="na">Sin objetivo</i>'}</td>
          <td class="pv-fmt">${fcode(r.format)}<span>${esc(FORMATS[r.format] || '')}</span>${a ? `<small>${r._rows.length > 1 ? accLines(s, r).map(esc).join('<br>') : esc(a.handle)}</small>` : ''}</td>
          <td class="pv-idea"><b>${esc(r.title)}</b>${r.idea ? `<p>${multi(r.idea)}</p>` : ''}</td>
          <td class="pv-txt">${multi(r.script) || '<i class="na">Sin guion</i>'}</td>
          <td class="pv-txt pv-copy">${multi(r.copy) || '<i class="na">Sin copy</i>'}</td></tr>`; }).join('')}
      </tbody></table></div></section>`;
  }).join('');
}

function present(ctx) {
  const s = ctx.state, L = ctx.local;
  const ym = L.plMonth; const [y, m] = ym.split('-').map(Number);
  const rows = collapse(planned(ctx).filter((r) => r.planned_date.startsWith(ym)));
  if (!rows.length) { toast('No hay piezas planificadas en este mes'); return; }
  const scope = L.plAcc ? accLabel(s.accounts.find((a) => a.id === L.plAcc)) : L.plUnit ? unitName(s, L.plUnit) : store.user.role === 'creador' ? 'Mis cuentas' : 'Todas las facultades';
  const crIds = [...new Set(rows.map((r) => r.creator_id).filter(Boolean))];
  const crN = scopeCr(L) && isStaffUser() ? crName(s, scopeCr(L)) : !isStaffUser() ? (s.creators.find((c) => c.id === store.user.creator_id)?.name || store.user.name || '') : crIds.map((id) => crName(s, id)).join(', ');
  const mLabel = `${MONTHS[m - 1][0].toUpperCase() + MONTHS[m - 1].slice(1)} ${y}`;
  const calT = L.plCal != null ? calName(L.plCal, ym) : '';
  const headFor = (t, sub) => slideHead(t, `${calT ? `${esc(calT)} · ` : ''}${sub}`, crN);
  const brief = briefOf(s, scopeCr(L), ym); const bs = briefSlides(s, brief, rows);
  const accN = [...new Set(rows.flatMap((r) => r._rows).map((r) => s.accounts.find((a) => a.id === r.account_id)?.handle).filter(Boolean))];
  const cover = `<section class="pr-slide pv pv-cover"><div><img class="pv-logo" src="${LOGO}" alt="Universidad UTE"><h1 class="pv-title xl">PLAN DE CONTENIDOS</h1><h2 class="pv-sub">${calT && L.plCal ? `${esc(calT)} · ` : ''}${mLabel}${crN ? ` · ${esc(crN)}` : ''}</h2>
    <p class="pv-accs">${esc(accN.join(' · ') || scope)}</p><div class="pv-stats"><div><b>${rows.length}</b><span>piezas</span></div>${FMT_ORDER.map((f) => [f, rows.filter((r) => r.format === f).length]).filter(([, n]) => n).map(([f, n]) => `<div style="--fc:${FORMAT_COLOR[f]}">${fcode(f)}<b>${n}</b><span>${FORMATS[f]}</span></div>`).join('')}</div></div></section>`;
  const thanks = `<section class="pr-slide pv pv-cover"><div><img class="pv-logo" src="${LOGO}" alt="Universidad UTE"><h1 class="pv-title xl">Muchas gracias.</h1></div></section>`;
  const ov = document.createElement('div'); ov.className = 'pr-overlay pv-deck';
  ov.innerHTML = `<div class="pr-bar"><b>${esc(crN || scope)} · ${mLabel}</b><span style="flex:1"></span><button class="btn sm" data-prp>‹</button><span class="pr-pos"></span><button class="btn sm" data-prn>›</button><button class="btn sm" data-print>Imprimir / PDF</button><button class="btn sm" data-prx>Cerrar</button></div><div class="pr-deck">${cover}${bs.head}${monthGrid(s, rows, ym, headFor('Calendario del mes', mLabel))}${weekSlides(s, rows, ym, headFor)}${bs.tail}${thanks}</div>`;
  document.body.appendChild(ov); document.body.classList.add('presenting');
  const all = [...ov.querySelectorAll('.pr-slide')]; let i = 0;
  const show = () => { all.forEach((sl, k) => sl.classList.toggle('on', k === i)); ov.querySelector('.pr-pos').textContent = `${i + 1} / ${all.length}`; };
  const close = () => { ov.remove(); document.body.classList.remove('presenting'); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'ArrowRight' || e.key === ' ') { i = Math.min(all.length - 1, i + 1); show(); } else if (e.key === 'ArrowLeft') { i = Math.max(0, i - 1); show(); } else if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  ov.querySelector('[data-prp]').onclick = () => { i = Math.max(0, i - 1); show(); };
  ov.querySelector('[data-prn]').onclick = () => { i = Math.min(all.length - 1, i + 1); show(); };
  ov.querySelector('[data-prx]').onclick = close;
  ov.querySelector('[data-print]').onclick = () => window.print();
  ov.querySelector('.pr-deck').onclick = (e) => { if (!e.target.closest('a,button,td')) { i = Math.min(all.length - 1, i + 1); show(); } };
  show();
}
