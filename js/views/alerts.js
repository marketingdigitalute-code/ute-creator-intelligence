// Alertas de comentarios: pendientes, gestionados a mano y respondidos.
// Cada usuario ve solo las publicaciones que la base le permite leer: el administrador ve todas,
// un creador solo las de sus cuentas o las que tiene asignadas (lo filtra Supabase, no esta vista).
import { esc, platBadge, thumb, fmtDate, ICONS, modal, toast } from '../ui/components.js';
import { bindPostClicks } from './shared.js';
import { store } from '../core/store.js';

const DAY = 86400000;
const ago = (iso) => { if (!iso) return ''; const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`; };
const isNew = (iso) => iso && Date.now() - new Date(iso).getTime() < 2 * DAY;
const byLast = (a, b) => ((b.cm.last_comment_at || '') > (a.cm.last_comment_at || '') ? 1 : -1);

/** Publicaciones por estado de sus comentarios. */
export const withStatus = (ctx, st) => (ctx.enriched || []).filter((x) => x.cm && x.cm.status === st).sort(byLast);
export const pendingComments = (ctx) => withStatus(ctx, 'pendiente');

const totals = (list) => ({ posts: list.length, comments: list.reduce((s, x) => s + (x.cm.unanswered || 0), 0), fresh: list.filter((x) => isNew(x.cm.last_comment_at)).length });

/** Campana de la barra superior. */
export function alertBell(ctx) {
  const t = totals(pendingComments(ctx));
  if (!t.posts) return `<button class="btn ghost bell" data-open-alerts title="Sin comentarios pendientes" aria-label="Alertas: sin comentarios pendientes">${ICONS.bell}</button>`;
  return `<button class="btn ghost bell on" data-open-alerts title="${t.comments} comentarios sin gestionar en ${t.posts} publicaciones" aria-label="Alertas: ${t.comments} comentarios sin gestionar">${ICONS.bell}<span class="bell-n">${t.comments > 99 ? '99+' : t.comments}</span></button>`;
}

/** Aviso al inicio del dashboard. */
export function alertBanner(ctx) {
  const t = totals(pendingComments(ctx)), g = withStatus(ctx, 'gestionado').length;
  if (!t.posts) return '';
  return `<div class="banner alertc">${ICONS.alert}<div><b>${t.comments} ${t.comments === 1 ? 'comentario' : 'comentarios'} sin gestionar</b> en ${t.posts} ${t.posts === 1 ? 'publicación' : 'publicaciones'}${t.fresh ? ` · <b>${t.fresh}</b> con comentarios de las últimas 48 h` : ''}${g ? ` · ${g} ${g === 1 ? 'gestionada' : 'gestionadas'} a mano` : ''}.</div><button class="btn sm" data-open-alerts>Ver y gestionar</button></div>`;
}

const TABS = [['pendiente', 'Pendientes'], ['gestionado', 'Gestionados a mano'], ['respondido', 'Respondidos']];

/** Lista completa en una ventana, con pestañas por estado. */
const F = { unit: '', cr: '' }; // filtros recordados mientras la sesión esté abierta
export function openAlerts(ctx, tab = 'pendiente') {
  const s = ctx.state, isStaff = store.user.role !== 'creador';
  const accOf = (id) => s.accounts.find((a) => a.id === id);
  const crAccs = (cr) => new Set((s.creator_accounts || []).filter((x) => x.creator_id === cr).map((x) => x.account_id));
  const pass = (x) => (!F.unit || accOf(x.account_id)?.unit_id === F.unit || x.unit_id === F.unit) && (!F.cr || x.creator_id === F.cr || crAccs(F.cr).has(x.account_id));
  const lists = Object.fromEntries(TABS.map(([k]) => [k, withStatus(ctx, k).filter(pass)]));
  const unitsWith = s.units.filter((u) => s.accounts.some((a) => a.unit_id === u.id) && (ctx.enriched || []).some((x) => x.cm && accOf(x.account_id)?.unit_id === u.id));
  const crs = isStaff ? s.creators.filter((c) => (s.creator_accounts || []).some((x) => x.creator_id === c.id)) : [];
  const uName = (u) => u.name.replace(' (DEMO)', '').replace('Institucional UTE', 'UTE oficial');
  const list = lists[tab];
  const row = (x) => { const a = accOf(x.account_id), h = x.cm.handling;
    const right = tab === 'respondido' ? `<span class="up">${x.cm.answered}</span><small>de ${x.cm.comments_top} respondidos</small>`
      : `<span class="${tab === 'pendiente' ? 'down' : 'muted'}">${x.cm.unanswered}</span><small>de ${x.cm.comments_top} sin respuesta en hilo</small>`;
    const act = tab === 'pendiente' ? `<button class="btn sm al-btn" data-handle="${esc(x.id)}">Marcar gestionado</button>`
      : tab === 'gestionado' ? `<button class="btn ghost sm al-btn" data-reopen="${esc(x.id)}">Volver a pendiente</button>` : '';
    return `<div class="dpost al-row" data-post="${esc(x.id)}" role="button" tabindex="0">${thumb(x)}<div><div class="rank-title">${tab === 'pendiente' && isNew(x.cm.last_comment_at) ? '<span class="pill p-lo">Nuevo</span> ' : ''}${esc(x.title)}</div>
      <div class="rank-sub">${platBadge(x.platform)} <span>${esc(a?.handle || 'asignada a usted (otra cuenta)')}</span><span>· publicada ${fmtDate(x.published_at)}</span><span>· último comentario ${ago(x.cm.last_comment_at) || '—'}</span></div>
      ${tab === 'gestionado' && h ? `<div class="small muted">Gestionado ${h.by_name ? `por ${esc(h.by_name)} ` : ''}${ago(h.at)}${h.note ? ` · “${esc(h.note)}”` : ''}</div>` : ''}</div>
      <div class="rank-val">${right}<span class="al-acts">${x.url && /^https?:\/\//.test(x.url) ? `<a class="al-go" href="${esc(x.url)}" target="_blank" rel="noopener" data-ext>${tab === 'respondido' ? 'Ver' : 'Responder'} ↗</a>` : ''}${act}</span></div></div>`; };
  const t = totals(lists.pendiente);
  const m = modal(`<div class="modal-head"><h2>Comentarios</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <div class="row al-filt"><select class="input sm" id="alUnit" aria-label="Facultad"><option value="">${isStaff ? 'Todas las facultades' : 'Todas mis facultades'}</option>${unitsWith.map((u) => `<option value="${esc(u.id)}" ${F.unit === u.id ? 'selected' : ''}>${esc(uName(u))}</option>`).join('')}</select>
      ${crs.length ? `<select class="input sm" id="alCr" aria-label="Creador"><option value="">Todos los creadores</option>${crs.map((c) => `<option value="${esc(c.id)}" ${F.cr === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}</div>
    <div class="seg al-tabs">${TABS.map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" data-altab="${k}">${l} <b>${lists[k].length}</b></button>`).join('')}</div>
    <p class="muted small">${tab === 'pendiente' ? (t.posts ? `${t.comments} comentarios de personas sin respuesta de la cuenta, en ${t.posts} publicaciones. Responda en la red o, si no requiere respuesta (spam, se atendió por mensaje directo, etc.), márquelo como gestionado. Si luego llega un comentario nuevo, vuelve a pendientes.` : 'No hay comentarios pendientes.')
      : tab === 'gestionado' ? 'Publicaciones que alguien marcó como gestionadas y no recibieron comentarios nuevos después.' : 'Publicaciones donde la cuenta respondió todos los comentarios dentro del hilo.'}
      Se revisa en cada sincronización (cada hora).</p>
    <div class="dposts">${list.map(row).join('') || '<p class="muted small">Nada en esta lista.</p>'}</div>`, { wide: true });
  const refilter = () => { m.close(); openAlerts(ctx.fresh ? ctx.fresh() : ctx, tab); };
  m.el.querySelector('#alUnit')?.addEventListener('change', (e) => { F.unit = e.target.value; refilter(); });
  m.el.querySelector('#alCr')?.addEventListener('change', (e) => { F.cr = e.target.value; refilter(); });
  m.el.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-altab]'); if (tb) { e.stopPropagation(); m.close(); openAlerts(ctx.fresh ? ctx.fresh() : ctx, tb.dataset.altab); return; }
    const hb = e.target.closest('[data-handle],[data-reopen]'); if (!hb) return;
    e.stopPropagation(); e.preventDefault();
    const id = hb.dataset.handle || hb.dataset.reopen, action = hb.dataset.handle ? 'gestionado' : 'reabierto';
    const note = action === 'gestionado' ? (prompt('Nota opcional (por qué se marca como gestionado):', '') ?? null) : null;
    if (action === 'gestionado' && note === null) return; // canceló
    hb.disabled = true;
    try { await store.logHandling(id, action, note || null); toast(action === 'gestionado' ? 'Marcado como gestionado' : 'Vuelve a pendientes'); m.close(); ctx.rerender?.(); openAlerts(ctx.fresh ? ctx.fresh() : ctx, tab); }
    catch (err) { hb.disabled = false; toast('No se pudo guardar: ' + err.message); }
  }, true);
  bindPostClicks(m.el, ctx);
}
