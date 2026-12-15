// "Día a día": qué se publicó un día concreto, a qué hora, en qué cuenta y cómo le va a cada publicación.
// Pensado para revisarse a diario. Sin datos inventados: lo que la red no entregó se muestra como "—".
import { esc, fmt, fmtCompact, isNum, empty, PLAT_COLOR } from '../ui/components.js';
import { PLATFORMS, FORMATS, FORMAT_COLOR } from '../core/analytics.js';
import { pageHead, bindPostClicks, accountOf } from './shared.js';
import { PERF } from './calendar.js';

const pad = (n) => String(n).padStart(2, '0');
const addD = (d, n) => { const [y, m, dd] = d.split('-').map(Number); const x = new Date(y, m - 1, dd + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const longDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${DIAS[new Date(y, m - 1, dd).getDay()]} ${dd} de ${MESES[m - 1]} de ${y}`; };
const n = (v) => (isNum(v) ? fmt(v, 'int') : '—');

export const dailyView = {
  render(ctx) {
    const s = ctx.state;
    if (!s.posts.length && !s.account_snapshots.length) return pageHead('Día a día', '', ctx) + empty('Sin datos', 'Importe publicaciones o conecte la API para revisar el día.', '<a class="btn primary" href="#importacion">Importar</a>');
    const lastPost = s.posts.reduce((m, x) => (x.published_at > m ? x.published_at : m), '');
    const day = (ctx.local.dayDate ??= lastPost || ctx.ref);
    const inScope = (a) => a && (ctx.f.platform === 'all' || a.platform === ctx.f.platform) && (ctx.f.unit === 'all' || a.unit_id === ctx.f.unit);
    const accById = new Map(s.accounts.map((a) => [a.id, a]));
    const xs = ctx.enriched.filter((x) => x.published_at === day && inScope(accById.get(x.account_id)))
      .sort((a, b) => (a.published_time || '99').localeCompare(b.published_time || '99'));
    // Promedio de publicaciones por día en los 28 días anteriores, para saber si el día fue normal.
    const prevFrom = addD(day, -28);
    const prevN = ctx.enriched.filter((x) => x.published_at >= prevFrom && x.published_at < day && inScope(accById.get(x.account_id))).length;
    const avg = prevN / 28;
    const sumK = (k) => { const v = xs.map((x) => x.m[k]).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
    const inter = xs.map((x) => x.interactions).filter(isNum);
    // Seguidores ganados/perdidos ese día, por cuenta (solo si la red los entregó).
    const snaps = s.account_snapshots.filter((z) => z.date === day && inScope(accById.get(z.account_id)) && (isNum(z.gained) || isNum(z.lost)));
    const gained = snaps.length ? snaps.reduce((t, z) => t + (z.gained || 0), 0) : null, lost = snaps.length ? snaps.reduce((t, z) => t + (z.lost || 0), 0) : null;
    const byAcc = new Map(); for (const x of xs) byAcc.set(x.account_id, (byAcc.get(x.account_id) || 0) + 1);
    const hours = Array.from({ length: 24 }, (_, h) => xs.filter((x) => x.published_time && Number(x.published_time.slice(0, 2)) === h));
    const maxH = Math.max(1, ...hours.map((h) => h.length));
    const lastSync = s.post_metrics.reduce((m, r) => (r.captured_at > m ? r.captured_at : m), '');

    const nav = `<div style="display:flex;flex-wrap:nowrap;gap:8px;align-items:center"><a class="btn ghost" href="#publicaciones">‹ Publicaciones</a>
      <button class="btn sm" id="dPrev" aria-label="Día anterior">‹</button>
      <input type="date" class="input sm" style="width:auto" id="dDate" value="${day}" aria-label="Día">
      <button class="btn sm" id="dNext" aria-label="Día siguiente">›</button>
      <button class="btn sm" id="dLast">Último día con publicaciones</button></div>`;
    const tile = (l, v, sub = '') => `<div class="dt"><span>${l}</span><b>${v}</b><small class="muted">${sub}</small></div>`;
    const tiles = `<div class="dtiles" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:14px 0">
      ${tile('Publicaciones', xs.length, `promedio ${fmt(avg, 'dec')} por día (28 días previos)`)}
      ${tile('Cuentas que publicaron', byAcc.size)}
      ${tile('Alcance acumulado', n(sumK('reach')), 'de lo publicado ese día')}
      ${tile('Reproducciones', n(sumK('views')))}
      ${tile('Interacciones', inter.length ? fmt(inter.reduce((a, b) => a + b, 0), 'int') : '—', 'me gusta, comentarios, compartidos y guardados')}
      ${tile('Seguidores del día', isNum(gained) ? `+${fmt(gained, 'int')} / −${fmt(lost, 'int')}` : '—', isNum(gained) ? `neto ${gained - lost >= 0 ? '+' : ''}${fmt(gained - lost, 'int')}` : 'sin dato de la red para este día')}
    </div>`;
    const timeline = `<div class="card"><h3 style="margin:0 0 10px">¿A qué hora se publicó?</h3>
      <div style="display:grid;grid-template-columns:repeat(24,1fr);gap:3px;align-items:end;height:90px">${hours.map((h, i) => `<div title="${pad(i)}:00 · ${h.length} publ." style="height:${h.length ? 14 + (h.length / maxH) * 70 : 4}px;border-radius:4px;background:${h.length ? '#E8561E' : 'rgba(41,41,41,.08)'}"></div>`).join('')}</div>
      <div style="display:grid;grid-template-columns:repeat(24,1fr);gap:3px;font-size:10px;color:var(--muted,#77746F);margin-top:4px">${hours.map((_, i) => `<span style="text-align:center">${i % 3 === 0 ? pad(i) : ''}</span>`).join('')}</div>
      ${xs.some((x) => !x.published_time) ? `<p class="small muted">${xs.filter((x) => !x.published_time).length} sin hora registrada.</p>` : ''}</div>`;
    const rows = xs.map((x) => { const a = accountOf(s, x.account_id); const pf = PERF[x.perf] || PERF.null;
      return `<tr data-post="${esc(x.id)}" tabindex="0" style="cursor:pointer">
        <td><b>${esc(x.published_time || '—')}</b></td>
        <td style="white-space:nowrap"><i class="dot" style="background:${PLAT_COLOR[x.platform]}"></i> ${esc(a?.handle || '')}</td>
        <td><span class="badge" style="background:${FORMAT_COLOR[x.format] || '#9A948A'};color:#fff">${esc(FORMATS[x.format] || 'Otro')}</span></td>
        <td style="max-width:320px">${esc(x.title || '')}</td>
        <td class="num">${n(x.m.reach)}</td><td class="num">${n(x.m.views)}</td><td class="num">${n(x.interactions)}</td>
        <td class="num">${n(x.m.shares)}</td><td class="num">${n(x.m.saves)}</td>
        <td><span class="perf ${pf[1]}">${pf[0]}${isNum(x.idx) ? ` (${x.idx >= 1 ? '+' : ''}${fmt((x.idx - 1) * 100, 'int')} %)` : ''}</span></td>
        <td style="white-space:nowrap">${x.url ? `<a data-ext href="${esc(x.url)}" target="_blank" rel="noopener">Abrir</a>` : ''}</td></tr>`; }).join('');
    const table = xs.length ? `<div class="card" style="margin-top:14px"><h3 style="margin:0 0 10px">Publicaciones del día (${xs.length})</h3><div style="overflow:auto"><table class="table ctab">
      <thead><tr><th>Hora</th><th>Cuenta</th><th>Tipo</th><th>Publicación</th><th class="num">Alcance</th><th class="num">Reprod.</th><th class="num">Interacc.</th><th class="num">Compart.</th><th class="num">Guard.</th><th>vs su promedio</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <p class="small muted" style="margin-top:8px">Las cifras son acumuladas hasta la última actualización${lastSync ? ` (${esc(lastSync)})` : ''}. Una publicación de hoy sigue sumando durante varios días.</p></div>`
      : `<div class="card" style="margin-top:14px"><p>No hay publicaciones registradas el ${esc(longDate(day))}${ctx.f.unit !== 'all' || ctx.f.platform !== 'all' ? ' con los filtros actuales' : ''}.</p></div>`;
    const accTable = snaps.length ? `<details class="card" style="margin-top:14px"><summary><b>Seguidores ganados y perdidos por cuenta</b> · ${snaps.length} cuentas</summary><table class="table" style="margin-top:8px"><thead><tr><th>Cuenta</th><th class="num">Ganados</th><th class="num">Perdidos</th><th class="num">Neto</th><th class="num">Total</th></tr></thead><tbody>
      ${snaps.map((z) => { const a = accById.get(z.account_id); return `<tr><td><i class="dot" style="background:${PLAT_COLOR[a.platform]}"></i> ${esc(a.handle)}</td><td class="num">${n(z.gained)}</td><td class="num">${n(z.lost)}</td><td class="num">${isNum(z.gained) && isNum(z.lost) ? (z.gained - z.lost >= 0 ? '+' : '') + fmt(z.gained - z.lost, 'int') : '—'}</td><td class="num">${n(z.followers)}</td></tr>`; }).join('')}</tbody></table></details>` : '';
    return pageHead('Día a día', `${longDate(day)} · qué se publicó, a qué hora y cómo le va`, ctx, nav) + tiles + timeline + table + accTable;
  },
  after(el, ctx) {
    const set = (d) => { if (d) { ctx.local.dayDate = d; ctx.rerender(); } };
    el.querySelector('#dDate')?.addEventListener('change', (e) => set(e.target.value));
    el.querySelector('#dPrev')?.addEventListener('click', () => set(addD(ctx.local.dayDate, -1)));
    el.querySelector('#dNext')?.addEventListener('click', () => set(addD(ctx.local.dayDate, 1)));
    el.querySelector('#dLast')?.addEventListener('click', () => { ctx.local.dayDate = null; ctx.rerender(); });
    bindPostClicks(el, ctx);
  },
};
