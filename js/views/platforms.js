// Elegir la red de una pieza, preguntar si también sale en las demás y dejar listo lo que se programa a mano en TikTok.
import { esc, modal, toast, PLAT_COLOR } from '../ui/components.js';
import { PLATFORMS, FORMATS } from '../core/analytics.js';
import { store } from '../core/store.js';
import { formatFor, siblings } from '../core/plan-order.js';
import { checkPiece, isAuto, liveJob, missingPlatforms, pairAccount, planInstant, planKey, staleJob, tiktokNote, tiktokState } from '../core/publish.js';
import { canRemind, openReady, reminderOf, setReminder } from './aviso.js';
import { accName, accOf, askAuthorize, canPublish, ecTime, links, mediaHtml } from './publish.js';

const ORDER = ['instagram', 'facebook', 'tiktok'];
const plan = () => store.state.content_plan || [];
const rowsOf = (id) => { const r = plan().find((x) => x.id === id); return r ? siblings(plan(), r) : []; };
const dot = (p) => `<i class="dot" style="background:${PLAT_COLOR[p]}"></i>`;
const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : xs[0] || '');

/** Botones de red sobre la lista de cuentas (en los formularios de una pieza). */
export function platformChips(accs) {
  const ps = ORDER.filter((p) => accs.some((a) => a.platform === p)); if (ps.length < 2) return '';
  return `<div class="pl-wide"><div class="qa-lab">Plataforma</div><div class="pf-row">${ps.map((p) => `<button type="button" class="pf-chip" data-pf="${p}" aria-pressed="false">${dot(p)}${PLATFORMS[p]}</button>`).join('')}</div></div>`;
}
/** Al tocar una red, la lista muestra solo sus cuentas y elige la que corresponde a la que ya estaba. */
export function bindPlatforms(f, ctx, getFormat, setFormat) {
  const sel = f.account_id, chips = [...f.querySelectorAll('[data-pf]')]; if (!sel || !chips.length) return;
  const show = (p) => {
    chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.pf === p)));
    for (const o of sel.options) if (o.value) o.hidden = o.disabled = !!p && accOf(o.value)?.platform !== p;
    for (const g of sel.querySelectorAll('optgroup')) g.hidden = [...g.children].every((o) => o.hidden);
  };
  show(accOf(sel.value)?.platform);
  sel.addEventListener('change', () => { const p = accOf(sel.value)?.platform; if (p) show(p); });
  chips.forEach((c) => c.addEventListener('click', () => {
    const p = c.dataset.pf, cur = accOf(sel.value); if (cur?.platform === p) return;
    show(p); const free = [...sel.options].filter((o) => o.value && !o.disabled).map((o) => o.value);
    const pick = cur ? pairAccount(ctx.state.accounts, plan(), cur, p) : null;
    sel.value = free.includes(pick) ? pick : free.length === 1 ? free[0] : '';
    const k = formatFor(p, getFormat()); if (k !== getFormat()) setFormat(k);
    if (sel.value) sel.dispatchEvent(new Event('change', { bubbles: true })); else sel.focus();
  }));
}

/** Después de guardar: pregunta por las otras redes y, si ya está aprobada, si la deja programada. */
export async function afterSave(ctx, id, { isNew = false, approved = false, art = false }) {
  try {
    let rows = rowsOf(id); const r = rows.find((x) => x.id === id); if (!r || r.status === 'publicado') return;
    const now = approved && r.status === 'aprobado';
    if (rows.length === 1 && (isNew || now) && store.planHas('multi_id') && await askMore(ctx, r)) { rows = rowsOf(id); ctx.rerender(); }
    if (r.status === 'aprobado' && (isNew || now || art)) { await offerSchedule(rows); ctx.rerender(); }
  } catch (e) { toast('La pieza quedó guardada, pero no se pudo completar: ' + e.message, 'err'); }
}

/** Botón "Automatizar publicación": revisa todas las cuentas, muestra el resumen y al aceptar guarda, aprueba y programa.
 *  drafts: la pieza del formulario en cada cuenta. save(): la guarda y devuelve su id (o null). */
export async function automate(ctx, drafts, save) {
  const jobs = store.state.publish_jobs; const busy = drafts.find((r) => ['publicando', 'publicado', 'revisar'].includes(liveJob(jobs, r)?.status)); if (busy) { toast(`En ${accName(busy.account_id)} esta pieza ya salió o está saliendo.`, 'err'); return; }
  const auto = drafts.filter((r) => isAuto(r.platform)), manual = drafts.filter((r) => !isAuto(r.platform)); const todo = auto.filter((r) => !liveJob(jobs, r));
  const store2 = async () => { const id = await save(); if (!id) return null; ctx.rerender(); const want = new Set(drafts.map((r) => r.account_id)); return rowsOf(id).filter((r) => want.has(r.account_id)); }; // solo las cuentas marcadas
  let rows = null;
  if (todo.length) { if (!(await askAuthorize(todo, false, { manual, save: async () => { rows = await store2(); return rows && rows.filter((r) => isAuto(r.platform) && !liveJob(store.state.publish_jobs, r)); } }))) return; }
  else { rows = await store2(); if (rows && auto.length) toast('Ya estaba automatizada con estos datos.', 'ok'); }
  for (const r of (rows || []).filter((x) => x.platform === 'tiktok' && x.status !== 'publicado' && (store.isAdmin() ? ttOpen(x) : !reminderOf(x.id) && tiktokState(store.state.plan_events, x) !== 'lista'))) await tiktokPack(r);
  ctx.rerender();
}

function askMore(ctx, r) {
  const accs = ctx.state.accounts, acc = accOf(r.account_id); const ps = acc ? missingPlatforms(accs, [r]) : []; if (!ps.length) return false;
  return new Promise((done) => {
    let ok = false;
    const m = modal(`<div class="modal-head"><h2>¿Programar también en ${list(ps.map((p) => PLATFORMS[p]))}?</h2></div>
      <p><b>${esc(r.title)}</b> quedó en ${esc(accName(r.account_id))}. Marque dónde más sale: se usa la misma pieza, con su fecha y su copy.</p>
      <div class="pf-ask">${ps.map((p) => { const pick = pairAccount(accs, plan(), acc, p);
        return `<div><label><input type="checkbox" data-pfon="${p}" ${pick ? 'checked' : ''}> ${dot(p)} ${PLATFORMS[p]}</label><select class="input" data-pfacc="${p}" aria-label="Cuenta de ${PLATFORMS[p]}"><option value="">Elegir cuenta…</option>${accs.filter((a) => a.platform === p).map((a) => `<option value="${esc(a.id)}" ${a.id === pick ? 'selected' : ''}>${esc(a.handle)}</option>`).join('')}</select>${p === 'tiktok' ? '<span class="small muted">TikTok se programa a mano: ARTI le deja el video y el copy listos para TikTok Studio.</span>' : ''}</div>`; }).join('')}</div>
      <div class="row" style="justify-content:flex-end"><button class="btn" data-close>No, solo en ${PLATFORMS[r.platform]}</button><button class="btn primary" id="pfOk">Sí, agregar</button></div>`, { onClose: () => done(ok) });
    m.el.querySelectorAll('[data-pfacc]').forEach((s) => s.addEventListener('change', () => { m.el.querySelector(`[data-pfon="${s.dataset.pfacc}"]`).checked = !!s.value; }));
    m.el.querySelector('#pfOk').addEventListener('click', async (e) => {
      const on = [...m.el.querySelectorAll('[data-pfon]:checked')].map((c) => m.el.querySelector(`[data-pfacc="${c.dataset.pfon}"]`));
      if (!on.length) return toast('Marque al menos una red o pulse "No".');
      const empty = on.find((s) => !s.value); if (empty) { empty.focus(); return toast(`Elija la cuenta de ${PLATFORMS[empty.dataset.pfacc]}.`); }
      e.target.disabled = true;
      try {
        const keep = ['id', 'title', 'topic', 'account_id', 'platform', 'unit_id', 'format', 'planned_date', 'planned_time', 'funnel_stage', 'status', 'copy', 'script', 'objective', 'idea', 'creator_id', 'calendar', 'media', 'audio'];
        const { failed } = await store.savePlanMulti(Object.fromEntries(keep.filter((k) => r[k] !== undefined).map((k) => [k, r[k]])), on.map((s) => s.value));
        if (failed.length) toast('No se agregó en todas: ' + failed.join(' · '), 'err'); else toast('Agregada en las redes elegidas', 'ok');
        ok = true; m.close();
      } catch (err) { toast('No se pudo agregar: ' + err.message, 'err'); e.target.disabled = false; }
    });
  });
}

const ttOpen = (r) => r.platform === 'tiktok' && r.status === 'aprobado' && !reminderOf(r.id) && tiktokState(store.state.plan_events, r) !== 'lista';
/** Pieza aprobada: qué red sale sola, cuál va a mano y qué le falta a cada una. */
async function offerSchedule(rows) {
  if (!canPublish()) return;
  const jobs = store.state.publish_jobs; const auto = store.canAutomate() ? rows.filter((r) => isAuto(r.platform) && r.status === 'aprobado' && !liveJob(jobs, r) && !reminderOf(r.id)) : []; const tt = rows.filter(ttOpen);
  const stop = (r) => checkPiece(r, accOf(r.account_id)).stop; const ready = auto.filter((r) => !stop(r).length);
  if (!ready.length && !tt.length) { if (auto.length) toast(`Aprobada. Para programarla: ${[...new Set(auto.flatMap(stop))].join(' ')}`); return; }
  const go = !tt.length ? ready.map((r) => r.id) : await new Promise((done) => {
    let out = null;
    const line = (r) => { const no = isAuto(r.platform) ? stop(r) : []; const can = !no.length;
      return `<div><label><input type="checkbox" data-sch="${esc(r.id)}" ${can ? 'checked' : 'disabled'}> ${dot(r.platform)} ${PLATFORMS[r.platform]}</label><span>${esc(accOf(r.account_id)?.handle || '')}</span><span class="small ${can ? 'muted' : 'pb-no'}">${can ? (isAuto(r.platform) ? `Sale sola el ${ecTime(planInstant(r))}.` : 'A mano: al continuar le muestro el video, el copy y la hora para TikTok Studio.') : no.map(esc).join(' ')}</span></div>`; };
    const m = modal(`<div class="modal-head"><h2>¿La programamos ya?</h2></div><p><b>${esc(rows[0].title)}</b> está aprobada.</p><div class="pf-ask">${[...auto, ...tt].map(line).join('')}</div>
      <div class="row" style="justify-content:flex-end"><button class="btn" data-close>Ahora no</button><button class="btn primary" id="schOk">Continuar</button></div>`, { onClose: () => done(out) });
    m.el.querySelector('#schOk').addEventListener('click', () => { out = [...m.el.querySelectorAll('[data-sch]:checked')].map((c) => c.dataset.sch); m.close(); });
  });
  if (!go?.length) return;
  const groups = new Map(); for (const r of ready.filter((x) => go.includes(x.id))) groups.set(r.format, [...(groups.get(r.format) || []), r]);
  for (const g of groups.values()) await askAuthorize(g);
  for (const r of tt.filter((x) => go.includes(x.id))) await tiktokPack(r);
}

/** Paquete para TikTok Studio: archivo, copy y hora, con la marca de "ya la programé". */
async function tiktokPack(r) {
  const media = r.media || []; const [view, down] = await Promise.all([links(media), links(media, true)]); const changed = tiktokState(store.state.plan_events, r) === 'cambio'; const at = planInstant(r);
  const av = canRemind() && store.canAutomate() && media.length && r.planned_time && at > new Date() && !changed;
  const far = at - Date.now() > 10 * 864e5; const past = r.planned_time && at < new Date();
  await new Promise((done) => {
    const m = modal(`<div class="modal-head"><h2>${changed ? 'Actualizar en TikTok' : 'Programar en TikTok'}</h2><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
      ${av ? `<div class="pl-note"><div><b>Desde el celular, sin descargar nada.</b><p>A esa hora le llega un aviso: lo toca, elige TikTok, pega el copy y publica.</p><button type="button" class="btn sm primary" id="ttAv">Avisarme al celular</button></div></div><p class="small muted">O déjela programada ahora desde la computadora:</p>` : ''}
      ${changed ? '<div class="pl-note warn"><b>La pieza cambió después de programarla en TikTok.</b><p>TikTok no deja editar un video programado: bórrelo en TikTok Studio y súbalo otra vez con estos datos.</p></div>' : ''}
      <p><b>${esc(accOf(r.account_id)?.handle || '')}</b> · ${r.planned_time ? `<b>${ecTime(at)}</b>` : `<b>${esc(r.planned_date)}</b> <span class="pb-no">(falta la hora)</span>`}</p>
      <ol><li>Descargue el archivo.${media.length ? '' : ' <span class="pb-no">Todavía no hay arte o video en la pieza.</span>'}<div class="pb-ms">${mediaHtml(media, view, false)}</div><span class="row pb-acts">${media.filter((x) => down[x.path]).map((x, i) => `<a class="btn sm" href="${esc(down[x.path])}" target="_blank" rel="noopener">Descargar${media.length > 1 ? ` ${i + 1}` : ''}</a>`).join('')}</span></li>
      <li>Copie el texto. <div class="pb-cap">${esc(r.copy || '(sin texto)')}</div>${r.copy ? '<button type="button" class="btn sm" id="ttCopy">Copiar copy</button>' : ''}</li>
      <li>Súbalo en TikTok Studio con esa cuenta, elija "Programar" y ponga la hora de arriba.<br><a class="btn sm" href="https://www.tiktok.com/tiktokstudio/upload" target="_blank" rel="noopener">Abrir TikTok Studio ↗</a></li></ol>
      ${far ? '<p class="small pb-warn">Faltan más de 10 días. Algunas cuentas de TikTok todavía no aceptan una fecha tan lejana.</p>' : past ? '<p class="small pb-warn">La fecha planificada ya pasó: cámbiela en la pieza o publíquelo ahora.</p>' : ''}
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-close>Después</button><button class="btn primary" id="ttDone">Ya la programé en TikTok</button></div>`, { onClose: done });
    m.el.querySelector('#ttCopy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(r.copy); toast('Copy copiado', 'ok'); } catch { toast('No se pudo copiar. Selecciónelo a mano.', 'err'); } });
    m.el.querySelector('#ttAv')?.addEventListener('click', async (e) => { e.target.disabled = true; if (await setReminder([r], true)) { toast(`Le avisamos al celular el ${ecTime(at)}`, 'ok'); m.close(); } else e.target.disabled = false; });
    m.el.querySelector('#ttDone').addEventListener('click', async (e) => { e.target.disabled = true; try { await store.planEvent(r.id, 'comentario', tiktokNote(r)); toast('Anotado. Si la pieza cambia, ARTI le avisará.', 'ok'); m.close(); } catch (err) { toast('No se pudo anotar: ' + err.message, 'err'); e.target.disabled = false; } });
  });
}
const ttChip = (st) => (st === 'lista' ? '<span class="pl-st" style="--sc:#2F7D5B">Programada en TikTok</span>' : st === 'cambio' ? '<span class="pl-st" style="--sc:#C2412D">Cambió: actualizar en TikTok</span>' : '<span class="pl-st" style="--sc:#9A948A">Por programar a mano</span>');
export function tiktokLine(r) {
  const st = tiktokState(store.state.plan_events, r); const g = r.status !== 'publicado' && reminderOf(r.id);
  if (g) return `<li><b>${esc(accName(r.account_id))}</b> <span class="pl-st" style="--sc:#2F7D5B">Aviso al celular</span> <span class="small">${g.sent_key === planKey(r) ? (g.devices ? 'Avisado · falta publicarla' : esc(g.last_error || 'Enviando el aviso')) : ecTime(planInstant(r))}</span> <button type="button" class="btn sm" data-ttready="${esc(r.id)}">Ver cómo queda lista</button>${store.canAutomate() ? ` <button type="button" class="btn sm" data-ttoff="${esc(r.id)}">Quitar aviso</button>` : ''}</li>`;
  return `<li><b>${esc(accName(r.account_id))}</b> ${ttChip(st)} ${r.status === 'aprobado' ? `<button type="button" class="btn sm" data-ttpack="${esc(r.id)}">${st === 'lista' ? 'Ver datos' : 'Preparar para TikTok'}</button>` : r.status === 'publicado' ? '' : '<span class="small pb-no">Falta marcar la pieza como aprobada.</span>'}</li>`;
}
export function bindTiktok(el, after, can = () => true) {
  el.querySelectorAll('[data-ttpack]').forEach((b) => b.addEventListener('click', async (e) => { e.stopPropagation(); if (!can()) return toast('Guarde primero los cambios de la pieza y vuelva a abrirla.'); const r = plan().find((x) => x.id === b.dataset.ttpack); if (r) { await tiktokPack(r); after(); } }));
  el.querySelectorAll('[data-ttready]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openReady(b.dataset.ttready, after); }));
  el.querySelectorAll('[data-ttoff]').forEach((b) => b.addEventListener('click', async (e) => { e.stopPropagation(); b.disabled = true; if (await setReminder([{ id: b.dataset.ttoff }], false)) toast('Aviso apagado', 'ok'); after(); }));
}

const today = () => new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10);
/** Aviso de Planificación: lo que hay que subir a TikTok Studio en los próximos 3 días o que cambió después de programarlo. */
export function tiktokNotice() {
  const lim = new Date(Date.now() - 5 * 36e5 + 3 * 864e5).toISOString().slice(0, 10);
  const xs = plan().filter((r) => ttOpen(r) && r.planned_date >= today() && (r.planned_date <= lim || tiktokState(store.state.plan_events, r) === 'cambio'));
  return xs.length ? `<div class="pl-note"><div><b>${xs.length === 1 ? '1 pieza de TikTok espera' : `${xs.length} piezas de TikTok esperan`} que alguien ${xs.length === 1 ? 'la programe' : 'las programe'} en TikTok Studio.</b> <button class="btn sm" data-pltab="pub">Ver</button></div></div>` : '';
}

/** Pestaña "Publicación": piezas aprobadas que todavía no están programadas en alguna red. */
export function readyHtml() {
  const jobs = store.state.publish_jobs; const groups = new Map();
  for (const r of plan()) if (r.status === 'aprobado' && r.planned_date >= today() && (isAuto(r.platform) ? !reminderOf(r.id) && !liveJob(jobs, r) && !staleJob(jobs, r) : ttOpen(r))) { const k = r.multi_id || r.id; groups.set(k, [...(groups.get(k) || []), r]); }
  const xs = [...groups.values()].sort((a, b) => planInstant(a[0]) - planInstant(b[0]));
  return `<div class="card" style="margin-top:14px"><h3>Aprobadas sin programar${xs.length ? ` (${xs.length})` : ''}</h3>${xs.length ? `<ul class="pb-l">${xs.slice(0, 40).map((g) => { const r = g[0]; const auto = g.filter((x) => isAuto(x.platform)); const no = [...new Set(auto.flatMap((x) => checkPiece(x, accOf(x.account_id)).stop))];
    return `<li><b>${r.planned_time ? ecTime(planInstant(r)) : esc(r.planned_date)}</b> <span>${esc(r.title)} · ${esc(FORMATS[r.format] || '')}</span> ${g.map((x) => `<span class="small">${dot(x.platform)} ${PLATFORMS[x.platform]}</span>`).join(' ')} <button class="btn ghost sm" data-plan="${esc(r.id)}">Abrir pieza</button>${no.length ? `<span class="small pb-no">${no.map(esc).join(' ')}</span>` : ''}${(auto.length && store.canAutomate() && no.length === 0) || g.some(ttOpen) ? `<button class="btn primary sm" data-sched="${esc(r.id)}">Automatizar</button>` : ''}</li>`; }).join('')}</ul>` : '<p class="small muted">Todo lo aprobado ya está programado.</p>'}</div>`;
}
export function bindReady(el, ctx) {
  el.querySelectorAll('[data-sched]').forEach((b) => b.addEventListener('click', async (e) => { e.stopPropagation(); await offerSchedule(rowsOf(b.dataset.sched)); ctx.rerender(); }));
}
