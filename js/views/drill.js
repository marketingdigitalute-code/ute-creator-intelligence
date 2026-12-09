// Navegación hasta el dato: de una cifra (p. ej. "Alcance") a la lista de publicaciones que la componen,
// ordenadas por esa métrica, y de ahí a la ficha de cada publicación.
import { esc, fmt, isNum, platBadge, thumb, fmtDate, ICONS, modal } from '../ui/components.js';
import { PLATFORMS } from '../core/analytics.js';
import { bindPostClicks } from './shared.js';

export const DRILL = {
  'Alcance': { get: (x) => x.m.reach, kind: 'int', unit: 'de alcance' },
  'Reproducciones': { get: (x) => x.m.views, kind: 'int', unit: 'reproducciones' },
  'Interacciones': { get: (x) => x.interactions, kind: 'int', unit: 'interacciones' },
  'Engagement': { get: (x) => x.er, kind: 'pct2', unit: 'de engagement' },
  'Engagement por alcance': { get: (x) => x.er, kind: 'pct2', unit: 'de engagement' },
  'Comentarios': { get: (x) => x.m.comments, kind: 'int', unit: 'comentarios' },
  'Compartidos y envíos': { get: (x) => x.m.shares, kind: 'int', unit: 'compartidos' },
  'Guardados': { get: (x) => x.m.saves, kind: 'int', unit: 'guardados' },
  'Me gusta': { get: (x) => x.m.likes, kind: 'int', unit: 'me gusta' },
  'Clics en publicaciones': { get: (x) => x.m.clicks, kind: 'int', unit: 'clics' },
  'Clics': { get: (x) => x.m.clicks, kind: 'int', unit: 'clics' },
  'Leads': { get: (x) => x.m.leads, kind: 'int', unit: 'leads' },
  'Segundos vistos por video': { get: (x) => x.m.avg_watch_s, kind: 'sec', unit: 'vistos en promedio' },
  'Visitas al perfil': { get: (x) => x.m.profile_visits, kind: 'int', unit: 'visitas al perfil' },
  'Publicaciones': { get: (x) => x.published_at, kind: 'date', unit: '' },
  'Seguidores': { get: (x) => x.m.follows, kind: 'int', unit: 'seguidores nuevos', note: 'Publicaciones que más seguidores trajeron (dato por publicación que entrega Instagram). El total de seguidores de la cuenta no se puede atribuir a publicaciones una por una.' },
  'Crecimiento neto': { get: (x) => x.m.follows, kind: 'int', unit: 'seguidores nuevos', note: 'Publicaciones que más seguidores trajeron (dato por publicación que entrega Instagram). Coincidir no prueba causa.' },
  'Seguidores ganados': { get: (x) => x.m.follows, kind: 'int', unit: 'seguidores nuevos', note: 'Publicaciones que más seguidores trajeron (dato por publicación que entrega Instagram). Coincidir no prueba causa.' },
};
export const drillAttr = (label, plat = '') => (DRILL[label] ? ` data-drill="${esc(label)}"${plat ? ` data-dplat="${esc(plat)}"` : ''} role="button" tabindex="0" title="Ver qué publicaciones forman esta cifra"` : '');

/** Abre la lista de publicaciones detrás de una cifra. */
export function openDrill(ctx, posts, label, opts = {}) {
  const d = DRILL[label]; if (!d) return;
  let plat = opts.plat || 'all', n = 25;
  const accOf = (id) => ctx.state.accounts.find((a) => a.id === id);
  const plats = [...new Set(posts.map((x) => x.platform))];
  const m = modal('', { wide: true });
  const draw = () => {
    const xs = posts.filter((x) => (plat === 'all' || x.platform === plat) && (d.kind === 'date' || isNum(d.get(x))))
      .sort((a, b) => (d.get(b) > d.get(a) ? 1 : d.get(b) < d.get(a) ? -1 : 0));
    const sinDato = posts.filter((x) => (plat === 'all' || x.platform === plat) && d.kind !== 'date' && !isNum(d.get(x))).length;
    m.el.innerHTML = `<div class="modal-head"><div><h2>${esc(label)} · publicación por publicación</h2><p class="muted small">${esc(opts.period || '')} · ${xs.length} publicaciones, de mayor a menor${sinDato ? ` · ${sinDato} sin este dato` : ''}. Haga clic en una para ver su ficha y su arte.</p></div><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
      ${d.note ? `<p class="small muted">${esc(d.note)}</p>` : ''}
      ${plats.length > 1 ? `<div class="seg" style="margin-bottom:10px"><button class="${plat === 'all' ? 'on' : ''}" data-dpl="all">Todas</button>${plats.map((p) => `<button class="${plat === p ? 'on' : ''}" data-dpl="${esc(p)}">${esc(PLATFORMS[p] || p)}</button>`).join('')}</div>` : ''}
      <div class="dposts">${xs.slice(0, n).map((x, i) => { const a = accOf(x.account_id); const v = d.get(x);
        return `<div class="dpost dr-row" data-post="${esc(x.id)}" role="button" tabindex="0"><div class="rank-n">${i + 1}</div>${thumb(x)}<div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)} <span>${esc(a?.handle || '')}</span><span>· ${fmtDate(x.published_at)}</span></div></div><div class="rank-val">${d.kind === 'date' ? fmtDate(v) : `<b>${fmt(v, d.kind)}</b><small>${esc(d.unit)}</small>`}</div></div>`; }).join('') || '<p class="muted small">Ninguna publicación del periodo tiene este dato.</p>'}</div>
      ${xs.length > n ? `<button class="btn" data-dmore style="margin-top:10px">Ver ${Math.min(25, xs.length - n)} más</button>` : ''}`;
  };
  draw();
  m.el.addEventListener('click', (e) => {
    const p = e.target.closest('[data-dpl]'); if (p) { plat = p.dataset.dpl; n = 25; draw(); return; }
    if (e.target.closest('[data-dmore]')) { n += 25; draw(); }
  });
  bindPostClicks(m.el, ctx);
}

/** Conecta todas las cifras con data-drill de un contenedor. */
export function bindDrills(el, ctx, getPosts, period = '') {
  const go = (t) => openDrill(ctx, getPosts(), t.dataset.drill, { plat: t.dataset.dplat, period });
  el.addEventListener('click', (e) => { const t = e.target.closest('[data-drill]'); if (t && !e.target.closest('[data-post],a')) go(t); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const t = e.target.closest('[data-drill]'); if (t) go(t); } });
}
