// Planificación de contenido: calendario de piezas planeadas (fecha, hora, red, cuenta, formato, copy y guion),
// horarios sugeridos según el historial de cada cuenta y un modo "Presentar" para mostrar el plan a la facultad.
// Lo que ve cada creador lo filtra la base (RLS): solo sus cuentas y lo planeado a su nombre.
import { esc, ICONS, modal, toast, confirmBox, PLAT_COLOR, isNum } from '../ui/components.js';
import { PLATFORMS, FORMATS, FORMAT_COLOR, FORMAT_SHORT, FUNNEL, WEEKDAYS, weekdayOf } from '../core/analytics.js';
import { pageHead } from './shared.js';
import { store } from '../core/store.js';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const STATUS = { idea: ['Idea', '#9A948A'], borrador: ['En producción', '#D97745'], aprobado: ['Aprobado', '#0F4495'], publicado: ['Publicado', '#2F7D5B'] };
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

function planned(ctx) {
  const L = ctx.local; const s = ctx.state;
  return (s.content_plan || []).filter((r) => (!L.plAcc || r.account_id === L.plAcc) && (!L.plUnit || r.unit_id === L.plUnit || s.accounts.find((a) => a.id === r.account_id)?.unit_id === L.plUnit)
    && (!L.plCr || r.creator_id === L.plCr) && (!L.plPlat || r.platform === L.plPlat))
    .sort((a, b) => (a.planned_date + (a.planned_time || '99')).localeCompare(b.planned_date + (b.planned_time || '99')));
}

function card(r, s) {
  const a = s.accounts.find((x) => x.id === r.account_id); const st = STATUS[r.status] || STATUS.idea;
  return `<button class="pl-card" data-plan="${esc(r.id)}" style="--pc:${PLAT_COLOR[r.platform] || '#999'};--sc:${st[1]}" title="${esc(`${r.title}\n${PLATFORMS[r.platform] || ''} · ${FORMATS[r.format] || ''} · ${a?.handle || ''}\n${st[0]}`)}">
    <span class="pl-t">${esc(r.planned_time || '--:--')}</span><span class="pl-f" style="--fc:${FORMAT_COLOR[r.format] || '#9A948A'}">${FORMAT_SHORT[r.format] || '·'}</span><span class="pl-n">${esc(r.title)}</span><i class="pl-s" title="${st[0]}"></i></button>`;
}

export const planView = {
  render(ctx) {
    const s = ctx.state, L = ctx.local;
    L.plMonth ??= today().slice(0, 7);
    const ym = L.plMonth; const [y, m] = ym.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    const rows = planned(ctx).filter((r) => r.planned_date.startsWith(ym));
    const byDay = new Map(); for (const r of rows) { if (!byDay.has(r.planned_date)) byDay.set(r.planned_date, []); byDay.get(r.planned_date).push(r); }
    const first = weekdayOf(`${ym}-01`);
    const cells = [];
    for (let i = 0; i < first; i++) cells.push('<div class="cal-cell off"></div>');
    for (let d = 1; d <= last; d++) {
      const key = `${ym}-${pad(d)}`; const xs = byDay.get(key) || [];
      cells.push(`<div class="cal-cell pl-cell ${key === today() ? 'ref' : ''} ${key < today() ? 'past' : ''}" data-newday="${key}"><div class="cal-d"><b>${d}</b><button class="pl-add" data-newday="${key}" title="Planificar en este día" aria-label="Planificar el ${d}">+</button></div>${xs.map((r) => card(r, s)).join('')}</div>`);
    }
    const accs = myAccounts(ctx);
    const unitsWith = s.units.filter((u) => accs.some((a) => a.unit_id === u.id));
    const isStaff = store.user.role !== 'creador';
    const crs = isStaff ? s.creators.filter((c) => (s.content_plan || []).some((r) => r.creator_id === c.id) || (s.creator_accounts || []).some((x) => x.creator_id === c.id)) : [];
    const cnt = (k) => rows.filter((r) => r.status === k).length;
    const sumByPlat = Object.keys(PLATFORMS).map((p) => [p, rows.filter((r) => r.platform === p).length]).filter(([, n]) => n);
    // Horarios sugeridos de las cuentas del filtro (o de todas las del usuario, hasta 6)
    const sugAccs = (L.plAcc ? accs.filter((a) => a.id === L.plAcc) : accs.filter((a) => !L.plUnit || a.unit_id === L.plUnit)).slice(0, 6);
    const sug = sugAccs.map((a) => ({ a, b: bestHours(ctx, a.id) })).filter((x) => x.b.hours.length);
    return `${pageHead('Planificación', 'Arme el calendario de contenido: fecha, hora, red, formato, copy y guion. Use "Presentar" para mostrarlo a la facultad.', ctx,
      `<button class="btn" id="plPresent">${ICONS.play}<span>Presentar</span></button><button class="btn primary" id="plNew">+ Nueva pieza</button>`)}
      <div class="card cal-top pl-top"><div class="cal-row">
        <div class="row cal-nav"><button class="btn ghost sm" id="plPrev" aria-label="Mes anterior">‹</button><b class="pl-month">${MONTHS[m - 1]} ${y}</b><button class="btn ghost sm" id="plNext" aria-label="Mes siguiente">›</button><button class="btn ghost sm" id="plToday">Hoy</button></div>
        <select class="input sm" id="plUnit" aria-label="Facultad"><option value="">${isStaff ? 'Todas las facultades' : 'Todas mis facultades'}</option>${unitsWith.map((u) => `<option value="${esc(u.id)}" ${L.plUnit === u.id ? 'selected' : ''}>${esc(unitName(s, u.id))}</option>`).join('')}</select>
        <select class="input sm" id="plAcc" aria-label="Cuenta"><option value="">Todas las cuentas</option>${accs.filter((a) => !L.plUnit || a.unit_id === L.plUnit).map((a) => `<option value="${esc(a.id)}" ${L.plAcc === a.id ? 'selected' : ''}>${esc(accLabel(a))}</option>`).join('')}</select>
        ${isStaff && crs.length ? `<select class="input sm" id="plCr" aria-label="Creador"><option value="">Todos los creadores</option>${crs.map((c) => `<option value="${esc(c.id)}" ${L.plCr === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
      </div>
      <div class="cal-row pl-sum"><span><b>${rows.length}</b> piezas en el mes</span>${Object.entries(STATUS).map(([k, [l, c]]) => `<span><i class="dot" style="background:${c}"></i>${l} <b>${cnt(k)}</b></span>`).join('')}${sumByPlat.map(([p, n]) => `<span><i class="dot" style="background:${PLAT_COLOR[p]}"></i>${PLATFORMS[p]} <b>${n}</b></span>`).join('')}</div></div>
      <div class="cal pl-cal">${WEEKDAYS.map((w) => `<div class="cal-h">${w}</div>`).join('')}${cells.join('')}</div>
      <div class="card dcard" style="margin-top:14px"><h3>Horarios sugeridos por cuenta</h3>
        ${sug.length ? `<div class="pl-sug">${sug.map(({ a, b }) => `<div><div><span class="dot" style="background:${PLAT_COLOR[a.platform]}"></span> <b>${esc(a.handle)}</b> <span class="small muted">${PLATFORMS[a.platform]}</span></div>
          <div class="small">${b.hours.map((h) => `<span class="pill p-hi">${pad(h.h)}:00</span>`).join(' ')} ${b.days.length ? `<span class="muted">· mejores días: ${b.days.map((d) => d.w).join(', ')}</span>` : ''}</div></div>`).join('')}</div>
          <p class="small muted">Horas en las que las publicaciones de cada cuenta rindieron más frente a su propio promedio (mínimo 3 publicaciones por hora). Es una guía, no una garantía: coincidir no prueba causa.</p>`
        : '<p class="small muted">Todavía no hay historial suficiente (hora de publicación y alcance) para sugerir horarios en estas cuentas.</p>'}</div>`;
  },
  after(el, ctx) {
    const L = ctx.local;
    const shift = (k) => { const [y, m] = L.plMonth.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); L.plMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; ctx.rerender(); };
    el.querySelector('#plPrev')?.addEventListener('click', () => shift(-1));
    el.querySelector('#plNext')?.addEventListener('click', () => shift(1));
    el.querySelector('#plToday')?.addEventListener('click', () => { L.plMonth = today().slice(0, 7); ctx.rerender(); });
    el.querySelector('#plUnit')?.addEventListener('change', (e) => { L.plUnit = e.target.value || null; L.plAcc = null; ctx.rerender(); });
    el.querySelector('#plAcc')?.addEventListener('change', (e) => { L.plAcc = e.target.value || null; ctx.rerender(); });
    el.querySelector('#plCr')?.addEventListener('change', (e) => { L.plCr = e.target.value || null; ctx.rerender(); });
    el.querySelector('#plNew')?.addEventListener('click', () => openEditor(ctx, { planned_date: today() }));
    el.querySelector('#plPresent')?.addEventListener('click', () => present(ctx));
    el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-plan]'); if (c) { const r = (ctx.state.content_plan || []).find((x) => x.id === c.dataset.plan); if (r) openEditor(ctx, r); return; }
      const d = e.target.closest('[data-newday]'); if (d && (e.target.closest('.pl-add') || e.target === d)) openEditor(ctx, { planned_date: d.dataset.newday });
    });
  },
};

/** Formulario de una pieza. */
function openEditor(ctx, r0) {
  const s = ctx.state, L = ctx.local;
  const accs = myAccounts(ctx);
  const isNew = !r0.id;
  const r = { status: 'idea', platform: '', format: 'reel', planned_time: '', title: '', copy: '', script: '', funnel_stage: '', account_id: L.plAcc || (accs.length === 1 ? accs[0].id : ''), creator_id: store.user.creator_id || '', ...r0 };
  if (!r.platform && r.account_id) r.platform = s.accounts.find((a) => a.id === r.account_id)?.platform || '';
  const isStaff = store.user.role !== 'creador';
  const m = modal('', { wide: true });
  const draw = () => {
    const a = s.accounts.find((x) => x.id === r.account_id);
    const b = a ? bestHours(ctx, a.id, r.format) : null;
    const max = COPY_MAX[r.platform] || 2200;
    m.el.innerHTML = `<div class="modal-head"><h2>${isNew ? 'Nueva pieza' : 'Editar pieza'}</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <form class="pl-form" id="plForm">
      <label class="pl-wide">Idea o título <input class="input" name="title" required maxlength="140" value="${esc(r.title)}" placeholder="Ej.: Un día en el laboratorio de Gastronomía"></label>
      <label>Cuenta <select class="input" name="account_id" required><option value="">Elegir…</option>${s.units.filter((u) => accs.some((x) => x.unit_id === u.id)).map((u) => `<optgroup label="${esc(unitName(s, u.id))}">${accs.filter((x) => x.unit_id === u.id).map((x) => `<option value="${esc(x.id)}" ${r.account_id === x.id ? 'selected' : ''}>${esc(accLabel(x))}</option>`).join('')}</optgroup>`).join('')}${accs.filter((x) => !x.unit_id).map((x) => `<option value="${esc(x.id)}" ${r.account_id === x.id ? 'selected' : ''}>${esc(accLabel(x))}</option>`).join('')}</select></label>
      <label>Formato <select class="input" name="format">${Object.entries(FORMATS).map(([k, l]) => `<option value="${k}" ${r.format === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Fecha <input class="input" type="date" name="planned_date" required value="${esc(r.planned_date || '')}"></label>
      <label>Hora <input class="input" type="time" name="planned_time" value="${esc(r.planned_time || '')}">
        ${b && b.hours.length ? `<span class="pl-hint">Sugeridas${b.byFormat ? ` para ${esc((FORMATS[r.format] || '').toLowerCase())}` : ''}: ${b.hours.map((h) => `<button type="button" class="pill p-hi" data-hour="${pad(h.h)}:00">${pad(h.h)}:00</button>`).join(' ')}</span>` : a ? '<span class="pl-hint">Sin historial suficiente para sugerir hora.</span>' : ''}</label>
      <label>Etapa del embudo <select class="input" name="funnel_stage"><option value="">Sin definir</option>${Object.entries(FUNNEL).map(([k, l]) => `<option value="${k}" ${r.funnel_stage === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Estado <select class="input" name="status">${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${isStaff ? `<label>Creador <select class="input" name="creator_id"><option value="">Sin asignar</option>${s.creators.map((c) => `<option value="${esc(c.id)}" ${r.creator_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
      <label class="pl-wide">Copy (texto de la publicación) <textarea class="input" name="copy" rows="5" maxlength="${max}" placeholder="Texto que acompaña la publicación, hashtags y menciones.">${esc(r.copy || '')}</textarea><span class="pl-hint"><span id="plCount">${(r.copy || '').length}</span> / ${max} caracteres</span></label>
      <label class="pl-wide">Guion <textarea class="input" name="script" rows="8" placeholder="Escenas, texto en pantalla, audio…">${esc(r.script || '')}</textarea>
        <span class="pl-hint"><button type="button" class="btn ghost sm" id="plTpl">Insertar plantilla de guion</button></span></label>
      <div class="pl-wide row pl-actions">${!isNew ? '<button type="button" class="btn ghost danger" id="plDel">Eliminar</button>' : ''}<span style="flex:1"></span><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary" type="submit">Guardar</button></div>
    </form>`;
    const f = m.el.querySelector('#plForm');
    const sync = () => { const fd = new FormData(f); for (const [k, v] of fd.entries()) r[k] = v; r.platform = s.accounts.find((x) => x.id === r.account_id)?.platform || r.platform; };
    f.account_id.addEventListener('change', () => { sync(); draw(); });
    f.format.addEventListener('change', () => { sync(); draw(); });
    f.copy.addEventListener('input', () => { m.el.querySelector('#plCount').textContent = f.copy.value.length; });
    m.el.querySelectorAll('[data-hour]').forEach((bt) => bt.addEventListener('click', () => { f.planned_time.value = bt.dataset.hour; }));
    m.el.querySelector('#plTpl')?.addEventListener('click', () => { f.script.value = (f.script.value ? f.script.value + '\n\n' : '') + GUION.replace(/\n\n/g, '\n'); f.script.focus(); });
    m.el.querySelector('#plDel')?.addEventListener('click', async () => {
      if (!(await confirmBox('Eliminar pieza', `Se eliminará "${r.title}" de la planificación. No afecta publicaciones ni métricas.`, 'Eliminar', true))) return;
      try { await store.deletePlan(r.id); toast('Pieza eliminada'); m.close(); ctx.rerender(); } catch (err) { toast('No se pudo eliminar: ' + err.message); }
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); sync();
      const acc = s.accounts.find((x) => x.id === r.account_id);
      if (!acc) { toast('Elija una cuenta'); return; }
      const row = { id: r.id, title: r.title.trim(), account_id: acc.id, platform: acc.platform, unit_id: acc.unit_id || null, format: r.format || null, planned_date: r.planned_date, planned_time: r.planned_time || null,
        funnel_stage: r.funnel_stage || null, status: r.status || 'idea', copy: r.copy || null, script: r.script || null, creator_id: (isStaff ? r.creator_id : store.user.creator_id) || null };
      if (!row.id) delete row.id;
      try { await store.savePlan(row); toast('Guardado'); m.close(); ctx.local.plMonth = row.planned_date.slice(0, 7); ctx.rerender(); } catch (err) { toast('No se pudo guardar: ' + err.message); }
    });
  };
  draw();
}

/** Modo presentación: una diapositiva por pieza, con portada y resumen. Se navega con flechas; "Imprimir / PDF" usa el navegador. */
function present(ctx) {
  const s = ctx.state, L = ctx.local;
  const ym = L.plMonth; const [y, m] = ym.split('-').map(Number);
  const rows = planned(ctx).filter((r) => r.planned_date.startsWith(ym));
  if (!rows.length) { toast('No hay piezas planificadas en este mes'); return; }
  const scope = L.plAcc ? accLabel(s.accounts.find((a) => a.id === L.plAcc)) : L.plUnit ? unitName(s, L.plUnit) : store.user.role === 'creador' ? 'Mis cuentas' : 'Todas las facultades';
  const dfmt = (d) => { const [yy, mm, dd] = d.split('-').map(Number); return `${WEEKDAYS[weekdayOf(d)]} ${dd} de ${MONTHS[mm - 1]}`; };
  const cover = `<section class="pr-slide pr-cover"><div><p class="pr-kicker">Plan de contenido</p><h1>${esc(scope)}</h1><h2>${MONTHS[m - 1]} ${y}</h2>
    <div class="pr-stats"><div><b>${rows.length}</b><span>piezas</span></div>${Object.keys(PLATFORMS).map((p) => [p, rows.filter((r) => r.platform === p).length]).filter(([, n]) => n).map(([p, n]) => `<div><b>${n}</b><span>${PLATFORMS[p]}</span></div>`).join('')}
    ${Object.keys(FORMATS).map((f) => [f, rows.filter((r) => r.format === f).length]).filter(([, n]) => n).map(([f, n]) => `<div><b>${n}</b><span>${FORMATS[f]}</span></div>`).join('')}</div></div></section>`;
  const agenda = `<section class="pr-slide"><div><p class="pr-kicker">Calendario</p><table class="pr-agenda">${rows.map((r) => { const a = s.accounts.find((x) => x.id === r.account_id); return `<tr><td>${dfmt(r.planned_date)}</td><td>${esc(r.planned_time || '')}</td><td><i class="dot" style="background:${PLAT_COLOR[r.platform]}"></i> ${esc(a?.handle || '')}</td><td>${esc(FORMATS[r.format] || '')}</td><td><b>${esc(r.title)}</b></td><td>${esc((STATUS[r.status] || STATUS.idea)[0])}</td></tr>`; }).join('')}</table></div></section>`;
  const slides = rows.map((r, i) => { const a = s.accounts.find((x) => x.id === r.account_id); const cr = s.creators.find((c) => c.id === r.creator_id);
    return `<section class="pr-slide"><div class="pr-piece">
      <div class="pr-meta"><span class="pr-n">${i + 1}/${rows.length}</span><span><i class="dot" style="background:${PLAT_COLOR[r.platform]}"></i> ${esc(PLATFORMS[r.platform] || '')} · ${esc(a?.handle || '')}</span><span class="pr-fmt" style="--fc:${FORMAT_COLOR[r.format] || '#999'}">${esc(FORMATS[r.format] || '')}</span><span>${dfmt(r.planned_date)}${r.planned_time ? ` · ${esc(r.planned_time)}` : ''}</span>${r.funnel_stage ? `<span>${esc(FUNNEL[r.funnel_stage])}</span>` : ''}${cr ? `<span>${esc(cr.name)}</span>` : ''}</div>
      <h1>${esc(r.title)}</h1>
      <div class="pr-cols">${r.copy ? `<div><h3>Copy</h3><p class="pr-text">${esc(r.copy)}</p></div>` : ''}${r.script ? `<div><h3>Guion</h3><p class="pr-text">${esc(r.script)}</p></div>` : ''}${!r.copy && !r.script ? '<p class="muted">Sin copy ni guion todavía.</p>' : ''}</div></div></section>`; }).join('');
  const ov = document.createElement('div'); ov.className = 'pr-overlay';
  ov.innerHTML = `<div class="pr-bar"><b>${esc(scope)} · ${MONTHS[m - 1]} ${y}</b><span style="flex:1"></span><button class="btn sm" data-prp>‹</button><span class="pr-pos"></span><button class="btn sm" data-prn>›</button><button class="btn sm" data-print>Imprimir / PDF</button><button class="btn sm" data-prx>Cerrar</button></div><div class="pr-deck">${cover}${agenda}${slides}</div>`;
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
  ov.querySelector('.pr-deck').onclick = (e) => { if (!e.target.closest('a,button')) { i = Math.min(all.length - 1, i + 1); show(); } };
  show();
}
