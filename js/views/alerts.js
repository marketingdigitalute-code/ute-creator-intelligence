// Alertas de comentarios sin responder.
// Cada usuario ve solo las publicaciones que la base le permite leer: el administrador ve todas,
// un creador solo las de sus cuentas o las que tiene asignadas (lo filtra Supabase, no esta vista).
import { esc, platBadge, thumb, fmtDate, ICONS, modal } from '../ui/components.js';
import { bindPostClicks } from './shared.js';

const DAY = 86400000;
const ago = (iso) => { if (!iso) return ''; const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`; };
const isNew = (iso) => iso && Date.now() - new Date(iso).getTime() < 2 * DAY;

/** Publicaciones con comentarios de personas sin respuesta de la cuenta, el comentario más reciente primero. */
export function pendingComments(ctx) {
  return (ctx.enriched || []).filter((x) => x.cm && x.cm.unanswered > 0)
    .sort((a, b) => ((b.cm.last_comment_at || '') > (a.cm.last_comment_at || '') ? 1 : -1));
}

const totals = (list) => ({ posts: list.length, comments: list.reduce((s, x) => s + x.cm.unanswered, 0), fresh: list.filter((x) => isNew(x.cm.last_comment_at)).length });

/** Campana de la barra superior. */
export function alertBell(ctx) {
  const t = totals(pendingComments(ctx));
  if (!t.posts) return `<button class="btn ghost bell" data-open-alerts title="Sin comentarios pendientes" aria-label="Alertas: sin comentarios pendientes">${ICONS.bell}</button>`;
  return `<button class="btn ghost bell on" data-open-alerts title="${t.comments} comentarios sin responder en ${t.posts} publicaciones" aria-label="Alertas: ${t.comments} comentarios sin responder">${ICONS.bell}<span class="bell-n">${t.comments > 99 ? '99+' : t.comments}</span></button>`;
}

/** Aviso al inicio del dashboard. */
export function alertBanner(ctx) {
  const t = totals(pendingComments(ctx));
  if (!t.posts) return '';
  return `<div class="banner alertc">${ICONS.alert}<div><b>${t.comments} ${t.comments === 1 ? 'comentario' : 'comentarios'} sin responder</b> en ${t.posts} ${t.posts === 1 ? 'publicación' : 'publicaciones'}${t.fresh ? ` · <b>${t.fresh}</b> con comentarios de las últimas 48 h` : ''}.</div><button class="btn sm" data-open-alerts>Ver y responder</button></div>`;
}

/** Lista completa en una ventana. */
export function openAlerts(ctx) {
  const list = pendingComments(ctx);
  const accOf = (id) => ctx.state.accounts.find((a) => a.id === id);
  const t = totals(list);
  const rows = list.map((x) => { const a = accOf(x.account_id); return `<div class="dpost" data-post="${esc(x.id)}" role="button" tabindex="0">${thumb(x)}<div><div class="rank-title">${isNew(x.cm.last_comment_at) ? '<span class="pill p-lo">Nuevo</span> ' : ''}${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)} <span>${esc(a?.handle || '')}</span><span>· publicada ${fmtDate(x.published_at)}</span><span>· último comentario ${ago(x.cm.last_comment_at)}</span></div></div><div class="rank-val"><span class="down">${x.cm.unanswered}</span><small>de ${x.cm.comments_top} sin responder</small>${x.url && /^https?:\/\//.test(x.url) ? `<a class="al-go" href="${esc(x.url)}" target="_blank" rel="noopener" data-ext>Responder ↗</a>` : ''}</div></div>`; }).join('');
  const m = modal(`<div class="modal-head"><h2>Comentarios sin responder</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <p class="muted small">${t.posts ? `${t.comments} comentarios de personas sin respuesta de la cuenta, en ${t.posts} publicaciones. Ordenado por el comentario más reciente.` : 'No hay comentarios pendientes en sus publicaciones.'}
    Se revisa en cada sincronización (cada hora). Se cuenta como respondido cuando la cuenta contestó dentro del hilo del comentario.</p>
    <div class="dposts">${rows}</div>`, { wide: true });
  bindPostClicks(m.el, ctx);
}
