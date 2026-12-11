// Comentarios: apartado propio para gestionar lo que la comunidad escribe.
// El equipo ve todo, con filtros por facultad, creador, cuenta y red, y un resumen por creador.
// Cada creador ve solo sus cuentas (lo filtra la base, RLS) con el resumen por cuenta.
import { esc, platBadge, thumb, fmtDate, toast } from '../ui/components.js';
import { PLATFORMS } from '../core/analytics.js';
import { pageHead, bindPostClicks } from './shared.js';
import { store } from '../core/store.js';

const DAY = 86400000;
const days = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / DAY) : null);
const ago = (iso) => { const d = days(iso); return d === null ? '' : d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`; };
const isNew = (iso) => iso && Date.now() - new Date(iso).getTime() < 2 * DAY;
const TABS = [['pendiente', 'Pendientes'], ['gestionado', 'Gestionados a mano'], ['respondido', 'Respondidos'], ['desconocido', 'Sin dato de respuesta']];
const uName = (u) => (u?.name || '').replace(' (DEMO)', '').replace('Institucional UTE', 'UTE oficial');

export const pendingCount = (ctx) => (ctx.enriched || []).filter((x) => x.cm && x.cm.status === 'pendiente').length;

export const commentsView = {
  render(ctx) {
    const s = ctx.state, L = ctx.local; const isStaff = store.user.role !== 'creador';
    L.cTab ??= 'pendiente';
    const accOf = (id) => s.accounts.find((a) => a.id === id);
    const crsOfAcc = (accId) => (s.creator_accounts || []).filter((x) => x.account_id === accId).map((x) => x.creator_id);
    const crsOf = (x) => [...new Set([x.creator_id, ...crsOfAcc(x.account_id)].filter(Boolean))];
    const base = (ctx.enriched || []).filter((x) => x.cm);
    const pass = (x) => (!L.cUnit || (accOf(x.account_id)?.unit_id || x.unit_id) === L.cUnit) && (!L.cCr || crsOf(x).includes(L.cCr))
      && (!L.cAcc || x.account_id === L.cAcc) && (!L.cPlat || x.platform === L.cPlat);
    const xs = base.filter(pass);
    const by = (st) => xs.filter((x) => x.cm.status === st).sort((a, b) => ((b.cm.last_comment_at || '') > (a.cm.last_comment_at || '') ? 1 : -1));
    const lists = Object.fromEntries(TABS.map(([k]) => [k, by(k)]));
    const pend = lists.pendiente; const unans = pend.reduce((t, x) => t + (x.cm.unanswered || 0), 0);
    const known = xs.filter((x) => x.cm.status !== 'desconocido');
    const top = known.reduce((t, x) => t + (x.cm.comments_top || 0), 0), ans = known.reduce((t, x) => t + (x.cm.answered || 0), 0);
    const rate = top ? ans / top : null;
    const oldest = pend.map((x) => days(x.cm.last_comment_at)).filter((d) => d !== null).sort((a, b) => b - a)[0];
    // Filtros con lo que existe
    const accsWith = s.accounts.filter((a) => base.some((x) => x.account_id === a.id));
    const unitsWith = s.units.filter((u) => accsWith.some((a) => a.unit_id === u.id));
    const crs = isStaff ? s.creators.filter((c) => (s.creator_accounts || []).some((x) => x.creator_id === c.id)) : [];
    const accPick = accsWith.filter((a) => (!L.cUnit || a.unit_id === L.cUnit) && (!L.cCr || crsOfAcc(a.id).includes(L.cCr)) && (!L.cPlat || a.platform === L.cPlat));
    // Resumen por creador (equipo) o por cuenta (creador)
    const groupRows = isStaff
      ? crs.map((c) => { const ys = xs.filter((x) => crsOf(x).includes(c.id)); return { id: c.id, name: c.name, ys }; })
      : accsWith.map((a) => ({ id: a.id, name: `${PLATFORMS[a.platform] || ''} · ${a.handle}`, ys: xs.filter((x) => x.account_id === a.id) }));
    const gTbl = groupRows.map((g) => { const p = g.ys.filter((x) => x.cm.status === 'pendiente'); const old = p.map((x) => days(x.cm.last_comment_at)).filter((d) => d !== null).sort((a, b) => b - a)[0];
      return { ...g, p: p.length, c: p.reduce((t, x) => t + (x.cm.unanswered || 0), 0), gest: g.ys.filter((x) => x.cm.status === 'gestionado').length, resp: g.ys.filter((x) => x.cm.status === 'respondido').length, old }; })
      .filter((g) => g.ys.length).sort((a, b) => b.c - a.c || b.p - a.p);
    const tab = L.cTab; const list = lists[tab];
    const row = (x) => { const a = accOf(x.account_id), h = x.cm.handling; const crN = isStaff ? crsOf(x).map((id) => s.creators.find((c) => c.id === id)?.name).filter(Boolean).join(', ') : '';
      const right = tab === 'respondido' ? `<span class="up">${x.cm.answered}</span><small>de ${x.cm.comments_top} respondidos</small>`
        : tab === 'desconocido' ? `<span class="muted">${x.cm.comments_top ?? '—'}</span><small>comentarios · Meta no indica quién respondió</small>`
        : `<span class="${tab === 'pendiente' ? 'down' : 'muted'}">${x.cm.unanswered}</span><small>de ${x.cm.comments_top} sin respuesta en hilo</small>`;
      const act = tab === 'pendiente' ? `<button class="btn sm al-btn" data-handle="${esc(x.id)}">Marcar gestionado</button>`
        : tab === 'gestionado' ? `<button class="btn ghost sm al-btn" data-reopen="${esc(x.id)}">Volver a pendiente</button>` : '';
      return `<div class="dpost al-row" data-post="${esc(x.id)}" role="button" tabindex="0">${thumb(x)}<div><div class="rank-title">${tab === 'pendiente' && isNew(x.cm.last_comment_at) ? '<span class="pill p-lo">Nuevo</span> ' : ''}${esc(x.title)}</div>
        <div class="rank-sub">${platBadge(x.platform)} <span>${esc(a?.handle || 'asignada a usted (otra cuenta)')}</span>${crN ? `<span>· ${esc(crN)}</span>` : ''}<span>· publicada ${fmtDate(x.published_at)}</span><span>· último comentario ${ago(x.cm.last_comment_at) || '—'}</span></div>
        ${tab === 'gestionado' && h ? `<div class="small muted">Gestionado ${h.by_name ? `por ${esc(h.by_name)} ` : ''}${ago(h.at)}${h.note ? ` · “${esc(h.note)}”` : ''}</div>` : ''}</div>
        <div class="rank-val">${right}<span class="al-acts">${x.url && /^https?:\/\//.test(x.url) ? `<a class="al-go" href="${esc(x.url)}" target="_blank" rel="noopener" data-ext>${tab === 'pendiente' ? 'Responder' : 'Ver'} ↗</a>` : ''}${act}</span></div></div>`; };
    const pct = (v) => (v === null ? '<span class="na">No disponible</span>' : `${Math.round(v * 100)}%`);
    const k = (l, v, c = '', sub = '') => `<div class="pd-k1"><span>${l}</span><b style="${c ? `color:${c}` : ''}">${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const anyF = L.cUnit || L.cCr || L.cAcc || L.cPlat;
    return `${pageHead('Comentarios', isStaff ? 'Lo que la comunidad escribió y todavía no tiene respuesta de la cuenta, por facultad y por creador.' : 'Comentarios en sus cuentas que todavía no tienen respuesta. Responda en la red o márquelos como gestionados.', ctx)}
      <div class="card cal-top pl-top"><div class="cal-row">
        <select class="input sm" id="cUnit" aria-label="Facultad"><option value="">${isStaff ? 'Todas las facultades' : 'Todas mis facultades'}</option>${unitsWith.map((u) => `<option value="${esc(u.id)}" ${L.cUnit === u.id ? 'selected' : ''}>${esc(uName(u))}</option>`).join('')}</select>
        ${crs.length ? `<select class="input sm" id="cCr" aria-label="Creador"><option value="">Todos los creadores</option>${crs.map((c) => `<option value="${esc(c.id)}" ${L.cCr === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
        <select class="input sm" id="cAcc" aria-label="Cuenta"><option value="">Todas las cuentas</option>${accPick.map((a) => `<option value="${esc(a.id)}" ${L.cAcc === a.id ? 'selected' : ''}>${esc(PLATFORMS[a.platform] || '')} · ${esc(a.handle)}</option>`).join('')}</select>
        <select class="input sm" id="cPlat" aria-label="Red"><option value="">Todas las redes</option>${[...new Set(accsWith.map((a) => a.platform))].map((p) => `<option value="${p}" ${L.cPlat === p ? 'selected' : ''}>${PLATFORMS[p] || p}</option>`).join('')}</select>
        ${anyF ? '<button class="btn ghost sm" id="cReset">Ver todo</button>' : ''}</div></div>
      <div class="pd-k cm-k">${k('Publicaciones con pendientes', pend.length, pend.length ? '#C2412D' : '#2F7D5B')}${k('Comentarios sin respuesta', unans, unans ? '#C2412D' : '')}${k('Nuevos (48 h)', pend.filter((x) => isNew(x.cm.last_comment_at)).length)}
        ${k('Pendiente más antiguo', oldest === undefined ? '—' : oldest <= 0 ? 'hoy' : `${oldest} d`)}${k('Gestionados a mano', lists.gestionado.length)}${k('Tasa de respuesta en hilo', pct(rate), '', top ? `${ans} de ${top} comentarios` : '')}</div>
      ${gTbl.length > 1 || isStaff ? `<div class="card dcard"><h3>${isStaff ? 'Por creador' : 'Por cuenta'}</h3>${gTbl.length ? `<div class="pl-ctbl-wrap"><table class="tbl pl-ctbl"><thead><tr><th></th><th>Publicaciones pendientes</th><th>Comentarios sin respuesta</th><th>Más antiguo</th><th>Gestionados</th><th>Respondidos</th><th></th></tr></thead><tbody>
        ${gTbl.map((g) => `<tr><td><i class="dot" style="background:${g.c ? '#C2412D' : '#2F7D5B'}"></i> ${esc(g.name)}</td><td>${g.p}</td><td><b>${g.c}</b></td><td>${g.old === undefined ? '—' : g.old <= 0 ? 'hoy' : `${g.old} d`}</td><td>${g.gest}</td><td>${g.resp}</td><td><button class="btn ghost sm" data-cgroup="${esc(g.id)}">Ver</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small keep">Todavía no hay creadores con cuentas asignadas.</p>'}</div>` : ''}
      <div class="seg al-tabs" style="margin:14px 0 8px">${TABS.map(([k2, l]) => `<button class="${k2 === tab ? 'on' : ''}" data-ctab="${k2}">${l} <b>${lists[k2].length}</b></button>`).join('')}</div>
      <p class="small muted keep">${tab === 'pendiente' ? 'Responda en la red con "Responder ↗". Si no necesita respuesta (spam, se atendió por mensaje directo, etc.), use "Marcar gestionado". Si llega un comentario nuevo, vuelve a pendientes.'
        : tab === 'gestionado' ? 'Marcados como gestionados y sin comentarios nuevos después.' : tab === 'respondido' ? 'La cuenta respondió todos los comentarios dentro del hilo.'
        : 'Meta no entrega quién escribió estos comentarios (pasa sobre todo en Facebook), así que no se puede saber si se respondieron.'} Se revisa en cada sincronización (cada hora).</p>
      <div class="card dcard"><div class="dposts">${list.map(row).join('') || '<p class="muted small keep">Nada en esta lista con los filtros elegidos.</p>'}</div></div>`;
  },
  after(el, ctx) {
    const L = ctx.local;
    const set = (k) => (e) => { L[k] = e.target.value || null; if (k !== 'cAcc') L.cAcc = null; ctx.rerender(); };
    el.querySelector('#cUnit')?.addEventListener('change', set('cUnit'));
    el.querySelector('#cCr')?.addEventListener('change', set('cCr'));
    el.querySelector('#cAcc')?.addEventListener('change', set('cAcc'));
    el.querySelector('#cPlat')?.addEventListener('change', set('cPlat'));
    el.querySelector('#cReset')?.addEventListener('click', () => { L.cUnit = L.cCr = L.cAcc = L.cPlat = null; ctx.rerender(); });
    el.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-ctab]'); if (t) { L.cTab = t.dataset.ctab; ctx.rerender(); return; }
      const g = e.target.closest('[data-cgroup]'); if (g) { if (store.user.role !== 'creador') L.cCr = g.dataset.cgroup; else L.cAcc = g.dataset.cgroup; ctx.rerender(); return; }
      const hb = e.target.closest('[data-handle],[data-reopen]'); if (!hb) return;
      e.stopPropagation(); e.preventDefault();
      const id = hb.dataset.handle || hb.dataset.reopen, action = hb.dataset.handle ? 'gestionado' : 'reabierto';
      const note = action === 'gestionado' ? (prompt('Nota opcional (por qué se marca como gestionado):', '') ?? null) : null;
      if (action === 'gestionado' && note === null) return;
      hb.disabled = true;
      try { await store.logHandling(id, action, note || null); toast(action === 'gestionado' ? 'Marcado como gestionado' : 'Vuelve a pendientes'); ctx.rerender(); }
      catch (err) { hb.disabled = false; toast('No se pudo guardar: ' + err.message); }
    }, true);
    bindPostClicks(el, ctx);
  },
};
