// Calendario de publicaciones: qué se subió, cuándo (día y hora) y cómo le fue a cada una frente a su propia cuenta.
import { esc, fmt, fmtCompact, isNum, ICONS, empty, modal, PLAT_COLOR } from '../ui/components.js';
import { filterPosts, PLATFORMS, FORMATS, FORMAT_COLOR, FORMAT_SHORT, scheduleMatrix, HOUR_BLOCKS, WEEKDAYS, weekdayOf } from '../core/analytics.js';
import { scheduledOf } from '../core/publish.js';
import { pieceMenu } from './publish.js';
import { pageHead, bindPostClicks, creatorName, accountOf } from './shared.js';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const PERF = { alto: ['Sobre su media', 'p-hi'], medio: ['En su media', 'p-mid'], bajo: ['Bajo su media', 'p-lo'], reciente: ['Aún acumulando', 'p-new'], null: ['Sin referencia', 'p-na'] };
const pad = (n) => String(n).padStart(2, '0');

function monthPeriod(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { from: `${ym}-01`, to: `${ym}-${pad(new Date(y, m, 0).getDate())}` };
}
const byTime = (a, b) => (a.published_at + (a.published_time || '99')).localeCompare(b.published_at + (b.published_time || '99'));

const PL_SHORT = { instagram: 'IG', facebook: 'FB', tiktok: 'TT' };
const ARROW = { alto: '<b class="ar up">▲</b>', bajo: '<b class="ar dn">▼</b>', medio: '<b class="ar eq">●</b>', reciente: '<b class="ar nw">◷</b>' };

function tipText(x, s) {
  const v = (k, l, f = fmtCompact) => (isNum(x.m[k]) ? `${l}: ${f(x.m[k])}` : null);
  return [x.title, `${PLATFORMS[x.platform]} · ${FORMATS[x.format] || ''} · ${accountOf(s, x.account_id)?.handle || ''}`, `${x.published_time || 'sin hora'} · ${(PERF[x.perf] || PERF.null)[0]}${isNum(x.idx) ? ` (${x.idx.toFixed(1)}×)` : ''}`,
    [v('reach', 'Alcance'), v('views', 'Reprod.'), v('shares', 'Compartidos'), v('saves', 'Guardados'), v('comments', 'Coment.')].filter(Boolean).join(' · ')].join('\n');
}
// Ficha mínima: miniatura (si la red la entrega) o bloque de color del tipo, y el nombre del tipo. Sin cifras.
function chip(x, s) {
  const col = FORMAT_COLOR[x.format] || '#9A948A';
  const th = x.thumbnail_url && /^(https:\/\/|data:image\/)/.test(x.thumbnail_url) ? `<img src="${esc(x.thumbnail_url)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph',textContent:'${FORMAT_SHORT[x.format] || '·'}'}))">` : `<span class="ph">${FORMAT_SHORT[x.format] || '·'}</span>`;
  return `<button class="cal-tile" style="--fc:${col}" data-post="${esc(x.id)}" title="${esc(tipText(x, s))}"><span class="cth">${th}</span><span class="ctl">${esc(FORMATS[x.format] || 'Otro')}</span><i class="cpl" style="background:${PLAT_COLOR[x.platform]}" aria-label="${PLATFORMS[x.platform]}"></i></button>`;
}

// Lo programado que todavía no sale: reloj con check. Clic para abrirlo, desprogramarlo o borrarlo.
function schedChip(r) {
  return `<button class="cal-tile is-sched" style="--fc:${FORMAT_COLOR[r.format] || '#9A948A'}" data-sched="${esc(r.id)}" aria-haspopup="menu" title="${esc(`${r.title}\nProgramada: sale sola a las ${r.planned_time}`)}"><span class="cth">${ICONS.clockok}</span><span class="ctl">${esc(r.planned_time)} ${esc(FORMATS[r.format] || '')}</span><i class="cpl" style="background:${PLAT_COLOR[r.platform]}" aria-label="${PLATFORMS[r.platform]}"></i></button>`;
}
export const calendar = {
  render(ctx) {
    const s = ctx.state;
    if (!s.posts.length) return pageHead('Calendario', '', ctx) + empty('Sin publicaciones', 'Importe publicaciones para ver el calendario.', '<a class="btn primary" href="#importacion">Importar</a>');
    ctx.local.calMonth ??= ctx.p.to.slice(0, 7); ctx.local.calColor ??= 'type'; ctx.local.calHide ??= [];
    const ym = ctx.local.calMonth; const [y, m] = ym.split('-').map(Number);
    const mp = monthPeriod(ym);
    const accOpts = s.accounts.filter((a) => (ctx.f.platform === 'all' || a.platform === ctx.f.platform) && (ctx.f.unit === 'all' || a.unit_id === ctx.f.unit) && s.posts.some((x) => x.account_id === a.id));
    if (ctx.local.calAcc && !accOpts.some((a) => a.id === ctx.local.calAcc)) ctx.local.calAcc = null;
    const accSel = `<select class="input sm cal-acc" id="calAcc" aria-label="Cuenta"><option value="">Todas las cuentas (${accOpts.length})</option>${s.units.filter((u) => accOpts.some((a) => a.unit_id === u.id)).map((u) => `<optgroup label="${esc(u.name.replace(' (DEMO)', ''))}">${accOpts.filter((a) => a.unit_id === u.id).map((a) => `<option value="${a.id}" ${ctx.local.calAcc === a.id ? 'selected' : ''}>${PLATFORMS[a.platform]} · ${esc(a.handle)}</option>`).join('')}</optgroup>`).join('')}${accOpts.some((a) => !a.unit_id) ? `<optgroup label="Sin unidad">${accOpts.filter((a) => !a.unit_id).map((a) => `<option value="${a.id}" ${ctx.local.calAcc === a.id ? 'selected' : ''}>${PLATFORMS[a.platform]} · ${esc(a.handle)}</option>`).join('')}</optgroup>` : ''}</select>`;
    const byAcc = (x) => !ctx.local.calAcc || x.account_id === ctx.local.calAcc;
    const all = filterPosts(ctx.enriched, { ...ctx.f, format: 'all' }, mp).filter(byAcc).sort(byTime);
    const posts = all.filter((x) => !ctx.local.calHide.includes(x.format) && (!ctx.local.calAcc || x.account_id === ctx.local.calAcc));
    const byDay = new Map(); for (const x of posts) { if (!byDay.has(x.published_at)) byDay.set(x.published_at, []); byDay.get(x.published_at).push(x); }
    const f = ctx.f; const sched = (s.content_plan || []).filter((r) => r.planned_date.startsWith(ym) && (f.platform === 'all' || r.platform === f.platform) && (f.unit === 'all' || r.unit_id === f.unit) && (f.creator === 'all' || r.creator_id === f.creator) && !ctx.local.calHide.includes(r.format) && byAcc(r) && scheduledOf(s.publish_jobs, [r]))
      .sort((a, b) => (a.planned_time || '').localeCompare(b.planned_time || ''));
    const first = weekdayOf(mp.from), days = +mp.to.slice(8);
    const cells = [];
    const MAXC = 5;
    for (let i = 0; i < first; i++) cells.push('<div class="cal-cell off"></div>');
    for (let d = 1; d <= days; d++) {
      const key = `${ym}-${pad(d)}`; const xs = byDay.get(key) || []; const sc = sched.filter((r) => r.planned_date === key);
      const isRef = key === ctx.ref;
      cells.push(`<div class="cal-cell ${xs.length || sc.length ? '' : 'empty'} ${isRef ? 'ref' : ''}"><div class="cal-d">${xs.length ? `<button class="cal-dn" data-day="${key}" title="Ver el día completo">${d}</button>` : `<b>${d}</b>`}</div>${xs.slice(0, MAXC).map((x) => chip(x, s)).join('')}${xs.length > MAXC ? `<button class="cal-more" data-day="${key}">+${xs.length - MAXC} más</button>` : ''}${sc.map(schedChip).join('')}</div>`);
    }
    const fmtCount = {}; all.forEach((x) => { fmtCount[x.format] = (fmtCount[x.format] || 0) + 1; });
    const fmts = Object.keys(FORMATS).filter((k) => fmtCount[k]);
    const monthsAvail = [...new Set(ctx.enriched.map((x) => x.published_at.slice(0, 7)))].sort().reverse();
    if (!monthsAvail.includes(ym)) monthsAvail.unshift(ym);
    const plat = ctx.f.platform;



    return `${pageHead('Calendario', 'Qué se publicó cada día y qué está programado (reloj con check). Pase el cursor para ver el detalle; clic para abrir la publicación.', ctx)}
    <div class="cal-top card">
      <div class="cal-row">
        <div class="seg seg-lg" role="group" aria-label="Plataforma">${[['all', 'Todas'], ...Object.entries(PLATFORMS)].map(([k, l]) => `<button data-cplat="${k}" class="${plat === k ? 'on' : ''}">${k === 'all' ? '' : `<i class="dot" style="background:${PLAT_COLOR[k]}"></i>`}${l}</button>`).join('')}</div>
        ${accSel}
        <div class="row cal-nav"><button class="btn ghost sm" id="calPrev" aria-label="Mes anterior">‹</button><select class="input sm cal-title" id="calJump" aria-label="Elegir mes">${monthsAvail.map((k) => { const [yy, mm] = k.split('-').map(Number); return `<option value="${k}" ${k === ym ? 'selected' : ''}>${MONTHS[mm - 1]} ${yy}</option>`; }).join('')}</select><button class="btn ghost sm" id="calNext" aria-label="Mes siguiente">›</button><button class="btn sm" id="calLast" title="Ir al último mes con publicaciones">Último mes</button></div>
      </div>
      <div class="cal-row">
        <div class="ftypes" aria-label="Tipos de publicación (clic para mostrar u ocultar)">${fmts.map((k) => `<button class="ftype ${ctx.local.calHide.includes(k) ? 'off' : ''}" data-ftype="${k}" style="--fc:${FORMAT_COLOR[k]}"><span class="ft">${FORMAT_SHORT[k]}</span>${FORMATS[k]}</button>`).join('') || '<span class="muted small">Sin publicaciones este mes</span>'}</div>
      </div>
    </div>
    <div class="cal">${WEEKDAYS.map((w) => `<div class="cal-h">${w}</div>`).join('')}${cells.join('')}</div>

    <p class="small muted" style="margin-top:10px">Clic en una publicación para ver su impacto. El mejor horario y el mejor formato están en <a href="#insights">Insights</a>.</p>`;
  },
  after(el, ctx) {
    const shift = (k) => { const [y, m] = ctx.local.calMonth.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); ctx.local.calMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; ctx.rerender(); };
    el.querySelector('#calPrev')?.addEventListener('click', () => shift(-1));
    el.querySelector('#calNext')?.addEventListener('click', () => shift(1));
    el.querySelector('#calJump')?.addEventListener('change', (e) => { ctx.local.calMonth = e.target.value; ctx.rerender(); });
    el.querySelector('#calAcc')?.addEventListener('change', (e) => { ctx.local.calAcc = e.target.value || null; ctx.rerender(); });
    el.querySelector('#calLast')?.addEventListener('click', () => { ctx.local.calMonth = ctx.ref.slice(0, 7); ctx.rerender(); });
    el.querySelectorAll('[data-cplat]').forEach((b) => b.addEventListener('click', () => ctx.setFilter('platform', b.dataset.cplat)));
    el.querySelectorAll('[data-ccol]').forEach((b) => b.addEventListener('click', () => { ctx.local.calColor = b.dataset.ccol; ctx.rerender(); }));
    el.querySelectorAll('[data-ftype]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.ftype, h = ctx.local.calHide; ctx.local.calHide = h.includes(k) ? h.filter((x) => x !== k) : [...h, k]; ctx.rerender(); }));
    bindPostClicks(el, ctx);
    el.querySelectorAll('[data-sched]').forEach((b) => b.addEventListener('click', () => pieceMenu(b, b.dataset.sched, { open: (r) => { ctx.local.plTab = 'cal'; ctx.local.plMonth = r.planned_date.slice(0, 7); ctx.local.plOpen = r.id; location.hash = '#planificacion'; }, after: () => ctx.rerender() })));
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-day]'); if (!b) return;
      const xs = filterPosts(ctx.enriched, { ...ctx.f, format: 'all' }, { from: b.dataset.day, to: b.dataset.day }).filter((x) => !ctx.local.calHide.includes(x.format) && (!ctx.local.calAcc || x.account_id === ctx.local.calAcc)).sort(byTime);
      const m = modal(`<div class="modal-head"><h2>${b.dataset.day.split('-').reverse().join('/')} · ${xs.length} publicaciones</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
        <div class="rank">${xs.map((x) => `<div class="rank-row" data-post="${esc(x.id)}" role="button" tabindex="0"><div class="rank-n">${x.published_time || '--:--'}</div><span class="ftype sm" style="--fc:${FORMAT_COLOR[x.format]}"><span class="ft">${FORMAT_SHORT[x.format] || '·'}</span>${FORMATS[x.format] || ''}</span><div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub"><i class="dot" style="background:${PLAT_COLOR[x.platform]}"></i> ${esc(accountOf(ctx.state, x.account_id)?.handle || '')} · ${esc(creatorName(ctx.state, x.creator_id))}</div></div><div class="rank-val"><span class="pill ${(PERF[x.perf] || PERF.null)[1]}">${(PERF[x.perf] || PERF.null)[0]}</span></div></div>`).join('')}</div>`);
      bindPostClicks(m.el, ctx);
    });
  },
};
