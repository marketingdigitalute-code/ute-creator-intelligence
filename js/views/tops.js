// "Top publicaciones": qué posts tuvieron más guardados, comentarios, compartidos… de un vistazo.
// Solo ordena valores reales; una publicación sin el dato no entra al ranking de esa métrica.
import { esc, fmt, fmtDate, isNum, platBadge, thumb } from '../ui/components.js';
import { FORMATS, PLATFORMS } from '../core/analytics.js';
import { accountOf, openLink } from './shared.js';

export const TOP_METRICS = {
  reach: ['Alcance', (x) => x.m.reach],
  interactions: ['Interacciones', (x) => x.interactions],
  saves: ['Guardados', (x) => x.m.saves],
  comments: ['Comentarios', (x) => x.m.comments],
  shares: ['Compartidos', (x) => x.m.shares],
  likes: ['Me gusta', (x) => x.m.likes],
  views: ['Reproducciones', (x) => x.m.views],
};
const NOTE = { saves: 'Facebook no entrega guardados.', shares: '' };

export const topOf = (posts, k, n) => { const get = TOP_METRICS[k][1]; return posts.filter((x) => isNum(get(x)) && get(x) > 0).sort((a, b) => get(b) - get(a)).slice(0, n); };

const mini = (x, i, k, s) => `<div class="tp-row" data-post="${esc(x.id)}" role="button" tabindex="0"><span class="tp-i">${i + 1}</span>${thumb(x)}
  <div class="tp-t"><b>${esc(x.title)}</b><div class="rank-sub"><span>${esc(accountOf(s, x.account_id)?.handle || '')}</span><span>· ${fmtDate(x.published_at)}</span></div></div>
  <div class="tp-v"><b>${fmt(TOP_METRICS[k][1](x), 'int')}</b></div>${openLink(x)}</div>`;

/** Tres columnas: más guardados, más comentarios, más compartidos (para el Dashboard). */
export function topTriple(ctx, posts, n = 3) {
  const s = ctx.state;
  const col = (k) => { const xs = topOf(posts, k, n); return `<div class="card dcard tp-col"><h3>Más ${esc(TOP_METRICS[k][0].toLowerCase())}</h3>${xs.length ? xs.map((x, i) => mini(x, i, k, s)).join('') : `<p class="small muted">Sin datos en el periodo. ${esc(NOTE[k] || '')}</p>`}</div>`; };
  return `<div class="tp-head"><h3>Las publicaciones que más…</h3><a class="btn sm" href="#contenido" data-toptab>Ver ranking completo →</a></div><div class="dgrid g3 tp-grid">${col('saves')}${col('comments')}${col('shares')}</div>`;
}

/** Tablero con pestañas por métrica y filtro por red (para Rankings). */
export function topBoard(ctx, posts, plain = false) { // plain: la red y la cuenta ya se eligieron arriba (Dashboard)
  const L = ctx.local, s = ctx.state; L.tpM ??= 'reach'; L.tpP ??= 'all'; L.tpN ??= 20; L.tpA ??= 'all';
  const plats = Object.keys(PLATFORMS).filter((pk) => posts.some((x) => x.platform === pk));
  const accIds = [...new Set(posts.filter((x) => L.tpP === 'all' || x.platform === L.tpP).map((x) => x.account_id))];
  if (L.tpA !== 'all' && !accIds.includes(L.tpA)) L.tpA = 'all';
  const ps = plain ? posts : posts.filter((x) => (L.tpP === 'all' || x.platform === L.tpP) && (L.tpA === 'all' || x.account_id === L.tpA));
  const xs = topOf(ps, L.tpM, L.tpN), total = topOf(ps, L.tpM, 1e9).length;
  const others = Object.keys(TOP_METRICS).filter((k) => k !== L.tpM).slice(0, 4);
  return `<div class="card tp-board">
    <div class="tp-tabs">${Object.entries(TOP_METRICS).map(([k, [l]]) => `<button class="qchip ${L.tpM === k ? 'on' : ''}" data-tpm="${k}">${esc(l)}</button>`).join('')}</div>
    ${plain ? '' : `<div class="tp-tabs tp-plat">${[['all', 'Todas las redes'], ...plats.map((pk) => [pk, PLATFORMS[pk]])].map(([k, l]) => `<button class="chip-x ${L.tpP === k ? 'on' : ''}" data-tpp="${k}">${esc(l)}</button>`).join('')}</div>
    ${accIds.length > 1 && accIds.length <= 12 ? `<div class="tp-tabs tp-plat">${[['all', 'Todas las cuentas'], ...accIds.map((id) => [id, accountOf(s, id)?.handle || 'Cuenta'])].map(([k, l]) => `<button class="chip-x ${L.tpA === k ? 'on' : ''}" data-tpa="${esc(k)}">${esc(l)}</button>`).join('')}</div>` : accIds.length > 12 ? `<div class="tp-tabs"><select class="input sm" style="width:auto" id="tpAcc" aria-label="Cuenta"><option value="all">Todas las cuentas (${accIds.length})</option>${accIds.map((id) => accountOf(s, id)).filter(Boolean).sort((a, b) => a.platform.localeCompare(b.platform) || a.handle.localeCompare(b.handle)).map((a) => `<option value="${esc(a.id)}" ${L.tpA === a.id ? 'selected' : ''}>${esc(PLATFORMS[a.platform])} · ${esc(a.handle)}</option>`).join('')}</select></div>` : ''}`}
    ${xs.length ? `<div class="table-wrap"><table class="ctab tp-table ask-t"><thead><tr><th>#</th><th></th><th>Publicación</th><th class="r">${esc(TOP_METRICS[L.tpM][0])}</th>${others.map((k) => `<th class="r">${esc(TOP_METRICS[k][0])}</th>`).join('')}<th></th></tr></thead><tbody>
      ${xs.map((x, i) => `<tr><td class="muted">${i + 1}</td><td class="cth" data-post="${esc(x.id)}">${thumb(x)}</td><td data-post="${esc(x.id)}" class="ctt"><b>${esc(x.title)}</b><div class="rank-sub">${platBadge(x.platform)} <span>${esc(accountOf(s, x.account_id)?.handle || '')}</span><span>· ${esc(FORMATS[x.format] || '')}</span><span>· ${fmtDate(x.published_at)}</span></div></td>
        <td class="r"><b class="tp-big">${fmt(TOP_METRICS[L.tpM][1](x), 'int')}</b></td>${others.map((k) => { const v = TOP_METRICS[k][1](x); return `<td class="r">${isNum(v) ? fmt(v, 'int') : '—'}</td>`; }).join('')}<td>${openLink(x)}</td></tr>`).join('')}
    </tbody></table></div>${total > xs.length ? `<div style="text-align:center;margin-top:10px"><button class="btn" id="tpMore">Ver más (${total - xs.length})</button></div>` : ''}`
    : `<p class="muted">Ninguna publicación tiene este dato en el periodo. ${esc(NOTE[L.tpM] || '')}</p>`}
  </div>`;
}

export function bindTopBoard(el, ctx) {
  const L = ctx.local;
  el.querySelectorAll('[data-tpm]').forEach((b) => b.addEventListener('click', () => { L.tpM = b.dataset.tpm; L.tpN = 20; ctx.rerender(); }));
  el.querySelectorAll('[data-tpp]').forEach((b) => b.addEventListener('click', () => { L.tpP = b.dataset.tpp; L.tpN = 20; ctx.rerender(); }));
  el.querySelectorAll('[data-tpa]').forEach((b) => b.addEventListener('click', () => { L.tpA = b.dataset.tpa; L.tpN = 20; ctx.rerender(); }));
  el.querySelector('#tpAcc')?.addEventListener('change', (e) => { L.tpA = e.target.value; L.tpN = 20; ctx.rerender(); });
  el.querySelector('#tpMore')?.addEventListener('click', () => { L.tpN += 20; ctx.rerender(); });
}
