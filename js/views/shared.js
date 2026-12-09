// Utilidades compartidas entre vistas.
import { esc, fmt, fmtCompact, fmtDate, isNum, platBadge, sourceBadge, info, modal, ICONS, PLAT_COLOR, thumb, avatar, NA, toast } from '../ui/components.js';
import { delta, fmtSigned } from '../core/metrics.js';
import { FORMATS, PLATFORMS, RANKINGS, accountBaselines, rankInAccount, MIN_BASE, baseKey, FUNNEL, FORMAT_COLOR, FORMAT_SHORT } from '../core/analytics.js';
import { store } from '../core/store.js';
import { GLOSSARY } from '../core/glossary.js';

export const periodTxt = (p) => `${fmtDate(p.from)} – ${fmtDate(p.to)}`;
export const unitName = (state, id) => state.units.find((u) => u.id === id)?.name || 'Sin unidad';
export const creatorName = (state, id) => state.creators.find((c) => c.id === id)?.name || '—';
export const accountOf = (state, id) => state.accounts.find((a) => a.id === id);

export function pageHead(title, sub, ctx, extra = '') {
  return `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="row">${extra}</div></div>`;
}

/** Texto que traduce un resultado a lenguaje natural (solo si hay datos para afirmarlo). */
export function story(key, cur, prev, noun) {
  const d = delta(cur, prev);
  if (!isNum(d.abs)) return isNum(cur) ? 'Sin dato del periodo anterior para comparar.' : 'La plataforma no entregó este dato para el periodo.';
  if (d.abs === 0) return `Se mantuvo igual que en el periodo anterior.`;
  const more = d.abs > 0;
  const map = {
    reach: `El contenido sumó ${fmt(Math.abs(d.abs))} ${more ? 'cuentas alcanzadas más' : 'cuentas alcanzadas menos'} que en el periodo anterior (alcance acumulado por publicación).`,
    views: `Los videos tuvieron ${fmt(Math.abs(d.abs))} reproducciones ${more ? 'más' : 'menos'} que en el periodo anterior.`,
    interactions: `Las personas realizaron ${fmt(Math.abs(d.abs))} acciones ${more ? 'más' : 'menos'} (me gusta, comentarios, compartidos y guardados).`,
    er_reach: `De cada 100 personas alcanzadas, ${fmt(cur, 'dec')} interactuaron (antes ${fmt(prev, 'dec')}).`,
    net: `La comunidad ${cur >= 0 ? 'creció' : 'se redujo'} en ${fmt(Math.abs(cur))} seguidores netos; ${more ? 'mejor' : 'menos'} que el periodo anterior (${fmtSigned(prev)}).`,
    followers_end: `La comunidad institucional ${more ? 'suma' : 'pierde'} ${fmt(Math.abs(d.abs))} seguidores frente al cierre del periodo anterior.`,
    posts: `Se publicaron ${fmt(Math.abs(d.abs))} contenidos ${more ? 'más' : 'menos'} que en el periodo anterior.`,
    leads: `Se registraron ${fmt(Math.abs(d.abs))} leads rastreables ${more ? 'más' : 'menos'}.`,
  };
  return map[key] || `${more ? 'Aumentó' : 'Disminuyó'} ${fmt(Math.abs(d.pct), 'pct')} frente al periodo anterior${noun ? ` (${noun})` : ''}.`;
}

export function coverageNote(cov, what = 'publicaciones') {
  if (!cov || cov.total === 0) return '';
  if (cov.n === cov.total) return `Dato disponible en las ${cov.total} ${what}.`;
  return `Dato disponible en ${cov.n} de ${cov.total} ${what}; el resto no lo reporta.`;
}

/** Fila de ranking de publicación. */
export function postRow(x, i, key, ctx) {
  const r = RANKINGS[key];
  const v = r.get(x);
  return `<div class="rank-row" data-post="${esc(x.id)}" role="button" tabindex="0"><div class="rank-n">${i + 1}</div>${thumb(x)}
    <div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)}<span>${esc(creatorName(ctx.state, x.creator_id))}</span><span>· ${fmtDate(x.published_at)}${x.published_time ? ` ${x.published_time}` : ''}</span></div></div>
    <div class="rank-val">${fmt(v, r.kind || 'int')}${r.suffix || ''}<small>${esc(r.label.toLowerCase())}</small></div>${openLink(x)}</div>`;
}

const PERF_LBL = { alto: ['Sobre su media', 'p-hi'], medio: ['En su media', 'p-mid'], bajo: ['Bajo su media', 'p-lo'], reciente: ['Aún acumulando', 'p-new'] };
export const perfPill = (x) => (PERF_LBL[x.perf] ? `<span class="pill ${PERF_LBL[x.perf][1]}">${PERF_LBL[x.perf][0]}</span>` : '');
export const openLink = (x, label = '') => (x.source === 'demo' ? `<span class="btn ${label ? '' : 'ghost sm ext'} disabled" title="DEMO: enlace ficticio" data-ext>${ICONS.link}${label ? `<span>${label} (DEMO)</span>` : ''}</span>` : x.url && /^https?:\/\//.test(x.url) ? `<a class="btn ${label ? 'primary' : 'ghost sm ext'}" href="${esc(x.url)}" target="_blank" rel="noopener" title="Abrir la publicación original" data-ext>${ICONS.link}${label ? `<span>${label}</span>` : ''}</a>` : '');

/** Ficha individual de publicación: lo esencial a la vista, el detalle plegado. */
/** Explica en una línea cómo se calculó el impacto de una publicación. */
export function impactExplain(x, handle = 'su cuenta') {
  if (!isNum(x.idx) || !isNum(x.base)) return '';
  const lvl = x.idx >= 1.3 ? ['rindió más que su promedio', 'up'] : x.idx <= 0.7 ? ['rindió menos que su promedio', 'down'] : ['en su promedio', ''];
  return `<div class="pm-imp"><div class="pm-imp-f"><span><small>Alcance</small><b>${fmt(x.m.reach, 'int')}</b></span><i>vs</i><span><small>Promedio de ${esc(handle)}</small><b>${fmt(x.base, 'int')}</b></span><i>=</i><span><small>vs su promedio</small><b class="${lvl[1]}">${x.idx >= 1 ? '+' : '−'}${fmt(Math.abs((x.idx - 1) * 100), 'int')} %</b></span></div>
    <p>Promedio = alcance típico (mediana) de ${x.baseN} ${x.format === 'historia' ? 'historias' : 'publicaciones'} de la misma cuenta ${x.baseWin === 'ventana' ? 'en los 180 días previos' : '(todo su historial, porque hubo menos de 5 en los 180 días previos)'}. +30 % o más = rindió más · −30 % o menos = rindió menos. Este resultado: <b class="${lvl[1]}">${lvl[0]}</b>.</p></div>`;
}

export function openPost(id, ctx) {
  const x = ctx.enriched.find((p) => p.id === id); if (!x) return;
  const s = ctx.state; const acc = accountOf(s, x.account_id);
  const caps = s.post_metrics.filter((m) => m.post_id === id).sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1));
  const base = accountBaselines(ctx.enriched).get(baseKey(x));
  const rk = rankInAccount(ctx.enriched, x);
  const enough = base && base.n >= MIN_BASE;
  const big = (label, v, med, kind = 'int', key) => {
    const ratio = enough && isNum(v) && med ? v / med : null;
    return `<div class="pm"><span>${label} ${key ? info(key) : ''}</span><b>${kind === 'int' ? fmtCompact(v) : fmt(v, kind)}</b>${isNum(ratio) ? `<em class="${ratio >= 1.3 ? 'up' : ratio <= 0.7 ? 'down' : ''}">${ratio >= 1 ? '▲ +' : '▼ −'}${fmt(Math.abs((ratio - 1) * 100), 'int')} % vs su promedio</em>` : '<em class="muted">sin referencia</em>'}</div>`;
  };
  // Métricas de impacto real primero: atención (segundos, retención) y acciones de valor (compartir, guardar, comentar).
  const IMPACT = [['avg_watch_s', 'Segundos vistos (prom.)', 'sec'], ['completion_rate', 'Vieron hasta el final', 'pct'], ['shares', 'Compartidos y envíos', 'int'], ['saves', 'Guardados', 'int'],
    ['comments', x.format === 'historia' ? 'Respuestas' : 'Comentarios', 'int'], ['likes', 'Me gusta', 'int'], ['follows', 'Nuevos seguidores', 'int'], ['profile_visits', 'Visitas al perfil', 'int'],
    ['reach', 'Alcance', 'int'], ['views', 'Reproducciones', 'int'], ['total_watch_s', 'Tiempo total visto', 'hours']];
  const isVideo = ['reel', 'video', 'tiktok'].includes(x.format);
  const VIDEO_ONLY = new Set(['avg_watch_s', 'completion_rate', 'total_watch_s', 'views']);
  const have = IMPACT.filter(([k]) => isNum(x.m[k])), missing = IMPACT.filter(([k]) => !isNum(x.m[k]) && (isVideo || x.format === 'historia' || !VIDEO_ONLY.has(k)));
  const k = (key, v, kind) => `<div><span>${esc(GLOSSARY[key]?.name || key)} ${info(key)}</span><b class="${isNum(v) ? '' : 'na'}">${isNum(v) ? fmt(v, kind) : NA}</b></div>`;
  const okImg = x.thumbnail_url && /^(https:\/\/|data:image\/)/.test(x.thumbnail_url);
  const art = !okImg ? '' : `<div class="pm-art">${okImg ? `<button class="pm-artbtn" type="button" data-zoom="${esc(x.thumbnail_url)}" title="Ver el arte en grande"><img src="${esc(x.thumbnail_url)}" alt="Arte de la publicación" referrerpolicy="no-referrer">${isVideo ? '<span class="pm-play">▶</span>' : ''}<em>Ver en grande</em></button>` : ''}
    ${okImg && isVideo ? '<div class="pm-artcta"><small class="muted">Es un video: aquí se ve su portada. Para reproducirlo use "Abrir publicación".</small></div>' : ''}</div>`;
  const m = modal(`<div class="modal-head"><div style="display:flex;gap:14px;align-items:center">${thumb(x)}<div><h2>${esc(x.title)}</h2><div class="rank-sub" style="margin-top:4px">${platBadge(x.platform)} ${sourceBadge(x.source)} <span>${esc(acc?.handle || '')}</span> <span>· ${fmtDate(x.published_at)}${x.published_time ? ` · ${x.published_time} h` : ''}</span> ${perfPill(x)}</div></div></div><div class="row">${openLink(x, 'Abrir publicación')}<button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div></div>
    ${art}
    ${impactExplain(x, acc?.handle)}
    <div class="pm-grid">${have.map(([k, l, kind]) => big(l, x.m[k], base?.[k + '_med'], kind, k)).join('')}</div>
    ${missing.length ? `<p class="small muted" style="margin:-4px 0 10px">Sin dato para esta publicación: ${missing.map(([, l]) => l.toLowerCase()).join(', ')}.</p>` : ''}
    <div class="pm-meta">${rk && enough ? `<span><b>#${rk.pos}</b> de ${rk.of} en ${esc(acc?.handle || 'su cuenta')}</span>` : ''}<span>${esc(creatorName(s, x.creator_id))}</span><span>${esc(unitName(s, x.unit_id))}</span><span>${esc(FORMATS[x.format] || '—')}${x.duration_s ? ` · ${x.duration_s} s` : ''}</span>${x.topic ? `<span>${esc(x.topic)}</span>` : ''}<span class="muted">captura ${fmtDate(x.captured_at)}</span></div>
    ${!enough ? '<p class="small muted">La cuenta tiene menos de 5 publicaciones con alcance: no hay referencia para comparar.</p>' : ''}
    <div class="classify"><div class="fsel"><label for="pcCreator">Creador</label><select id="pcCreator"><option value="">Sin asignar</option>${s.creators.filter((c) => c.active !== false || c.id === x.creator_id).map((c) => `<option value="${esc(c.id)}" ${c.id === x.creator_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="fsel"><label for="pcFunnel">Etapa del embudo</label><select id="pcFunnel"><option value="">Sin etapa</option>${Object.entries(FUNNEL).map(([k, l]) => `<option value="${k}" ${k === x.funnel_stage ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <button class="btn sm" id="pcSave" disabled>Guardar</button><span class="grow"></span><button class="btn sm" id="pcCompare">${ICONS.compare}<span>Comparar con otra</span></button></div>
    <div class="ai-box" id="aiBox"></div>
    <details class="more"><summary>${ICONS.chart}<span>Todas las métricas${caps.length > 1 ? ` · ${caps.length} capturas` : ''}</span></summary><div class="more-body">
    <div class="kv">${k('reach', x.m.reach)}${k('impressions', x.m.impressions)}${k('views', x.m.views)}${k('views_3s', x.m.views_3s)}${k('avg_watch_s', x.m.avg_watch_s, 'sec')}${k('total_watch_s', x.m.total_watch_s, 'hours')}${k('completion_rate', x.m.completion_rate, 'pct')}${k('likes', x.m.likes)}${k('comments', x.m.comments)}${k('shares', x.m.shares)}${k('saves', x.m.saves)}${k('interactions', x.interactions)}${k('profile_visits', x.m.profile_visits)}${k('clicks', x.m.clicks)}${k('leads', x.m.leads)}${k('er_reach', x.er, 'pct2')}</div>
    ${caps.length > 1 ? `<table style="margin-top:8px"><thead><tr><th>Captura</th><th class="r">Alcance</th><th class="r">Reproducciones</th><th class="r">Me gusta</th><th>Fuente</th></tr></thead><tbody>${caps.map((c) => `<tr><td>${fmtDate(c.captured_at)}</td><td class="r">${fmt(c.reach)}</td><td class="r">${fmt(c.views)}</td><td class="r">${fmt(c.likes)}</td><td>${sourceBadge(c.source)}</td></tr>`).join('')}</tbody></table>` : ''}</div></details>`, { wide: true });
  aiPanel(m.el.querySelector('#aiBox'), x);
  const cSel = m.el.querySelector('#pcCreator'), fSel = m.el.querySelector('#pcFunnel'), save = m.el.querySelector('#pcSave');
  const dirty = () => { save.disabled = (cSel.value || null) === (x.creator_id || null) && (fSel.value || null) === (x.funnel_stage || null); };
  cSel.onchange = dirty; fSel.onchange = dirty;
  save.onclick = async () => {
    try { await store.classifyPost(x.id, cSel.value || null, fSel.value || null); toast('Publicación clasificada.', 'ok'); m.close(); ctx.rerender(); } catch (e) { toast(e.message, 'err'); }
  };
  m.el.querySelector('#pcCompare').onclick = async () => { const other = await pickPost(ctx, x.id); if (other) comparePosts(x.id, other, ctx); };
}

const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DOW = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const p2 = (n) => String(n).padStart(2, '0');
/** Selector de publicación por calendario: se elige mes y día, luego la publicación. La búsqueda es opcional. */
export function pickPost(ctx, excludeId, title = 'Elegir publicación para comparar') {
  return new Promise((res) => {
    const base = ctx.enriched.find((p) => p.id === excludeId);
    const pool = ctx.enriched.filter((p) => p.id !== excludeId);
    const byDay = new Map(); for (const p of pool) { if (!byDay.has(p.published_at)) byDay.set(p.published_at, []); byDay.get(p.published_at).push(p); }
    const st = { ym: (base?.published_at || ctx.ref).slice(0, 7), day: null, q: '', plat: base?.platform || 'all', same: !!base };
    const visible = (xs) => xs.filter((p) => (st.plat === 'all' || p.platform === st.plat) && (!st.same || !base || p.format === base.format));
    const m = modal(`<div class="modal-head"><h2>${title}</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
      ${base ? `<p class="small muted" style="margin:-6px 0 10px">Comparando con: <b>${esc(base.title)}</b> · ${fmtDate(base.published_at)}</p>` : ''}
      <div class="pk-opts"><div class="seg" id="pkPlat">${[['all', 'Todas'], ...Object.entries(PLATFORMS)].map(([k, l]) => `<button data-pp="${k}">${l}</button>`).join('')}</div>
        ${base ? `<label class="small"><input type="checkbox" id="pkSame" checked> Solo ${esc((FORMATS[base.format] || 'mismo tipo').toLowerCase())}s</label>` : ''}
        <input class="input sm" id="ppq" placeholder="O buscar por título…" style="flex:1;min-width:160px"></div>
      <div class="pk"><div class="pk-cal"><div class="row between"><button class="btn ghost sm" id="pkPrev">‹</button><b id="pkTitle"></b><button class="btn ghost sm" id="pkNext">›</button></div><div class="pk-grid" id="pkGrid"></div></div>
      <div class="pk-list"><div class="small muted" id="pkHead"></div><div class="rank" id="ppl"></div></div></div>`, { wide: true, onClose: () => res(null) });
    const $m = (q) => m.el.querySelector(q);
    const row = (p) => `<div class="rank-row pick" data-pick="${esc(p.id)}" role="button" tabindex="0"><div class="rank-n small">${p.published_time || fmtDate(p.published_at).slice(0, 6)}</div><span class="ftype sm" style="--fc:${FORMAT_COLOR[p.format]}"><span class="ft">${FORMAT_SHORT[p.format] || '·'}</span></span><div><div class="rank-title">${esc(p.title)}</div><div class="rank-sub">${platBadge(p.platform)} ${esc(accountOf(ctx.state, p.account_id)?.handle || '')} · ${esc(creatorName(ctx.state, p.creator_id))}</div></div><div class="rank-val">${isNum(p.m.reach) ? fmtCompact(p.m.reach) : '—'}</div></div>`;
    const draw = () => {
      const [y, mo] = st.ym.split('-').map(Number); const days = new Date(y, mo, 0).getDate(); const first = (new Date(y, mo - 1, 1).getDay() + 6) % 7;
      $m('#pkTitle').textContent = `${MES[mo - 1]} ${y}`;
      let cells = DOW.map((d) => `<div class="pk-h">${d}</div>`).join('') + '<div></div>'.repeat(first);
      let lastWith = null;
      for (let d = 1; d <= days; d++) {
        const k = `${st.ym}-${p2(d)}`; const xs = visible(byDay.get(k) || []); if (xs.length) lastWith = k;
        const dots = [...new Set(xs.map((x) => x.format))].slice(0, 4).map((f) => `<i style="background:${FORMAT_COLOR[f]}"></i>`).join('');
        cells += `<button class="pk-d ${xs.length ? 'has' : ''} ${st.day === k ? 'on' : ''} ${base && base.published_at === k ? 'base' : ''}" data-pd="${k}" ${xs.length ? '' : 'disabled'}><span>${d}</span><span class="pk-dots">${dots}</span></button>`;
      }
      $m('#pkGrid').innerHTML = cells;
      if (!st.day || st.day.slice(0, 7) !== st.ym) st.day = lastWith;
      $m('#pkGrid').querySelector(`[data-pd="${st.day}"]`)?.classList.add('on');
      m.el.querySelectorAll('[data-pp]').forEach((b) => b.classList.toggle('on', b.dataset.pp === st.plat));
      let list;
      if (st.q) { const k = st.q.toLowerCase(); list = visible(pool).filter((p) => `${p.title} ${creatorName(ctx.state, p.creator_id)}`.toLowerCase().includes(k)).sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, 40); $m('#pkHead').textContent = `${list.length} resultados de búsqueda`; }
      else { list = st.day ? visible(byDay.get(st.day) || []).sort((a, b) => (a.published_time || '').localeCompare(b.published_time || '')) : []; $m('#pkHead').textContent = st.day ? `${fmtDate(st.day)} · ${list.length} publicaciones` : 'Sin publicaciones este mes con estos criterios'; }
      $m('#ppl').innerHTML = list.map(row).join('') || '<p class="muted">Elija otro día o mes.</p>';
    };
    const shift = (k) => { const [y, mo] = st.ym.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); st.ym = `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; st.day = null; draw(); };
    $m('#pkPrev').onclick = () => shift(-1); $m('#pkNext').onclick = () => shift(1);
    $m('#pkGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-pd]'); if (b) { st.day = b.dataset.pd; st.q = ''; $m('#ppq').value = ''; draw(); } });
    $m('#pkPlat').addEventListener('click', (e) => { const b = e.target.closest('[data-pp]'); if (b) { st.plat = b.dataset.pp; st.day = null; draw(); } });
    $m('#pkSame')?.addEventListener('change', (e) => { st.same = e.target.checked; st.day = null; draw(); });
    $m('#ppq').oninput = (e) => { st.q = e.target.value.trim(); draw(); };
    $m('#ppl').addEventListener('click', (e) => { const r = e.target.closest('[data-pick]'); if (r) { const id = r.dataset.pick; res(id); m.close(); } });
    draw();
  });
}

const CMP_ROWS = [['reach', 'Alcance', 'int'], ['views', 'Reproducciones', 'int'], ['interactions', 'Interacciones', 'int'], ['likes', 'Me gusta', 'int'], ['comments', 'Comentarios', 'int'], ['shares', 'Compartidos', 'int'], ['saves', 'Guardados', 'int'], ['profile_visits', 'Visitas al perfil', 'int'], ['avg_watch_s', 'Tiempo promedio', 'sec'], ['completion_rate', 'Finalización', 'pct'], ['clicks', 'Clics', 'int'], ['leads', 'Leads', 'int'], ['er', 'Engagement', 'pct2'], ['idx', 'vs su promedio', 'vs']];
const valOf = (x, k) => (k === 'interactions' ? x.interactions : k === 'er' ? x.er : k === 'idx' ? x.idx : x.m[k]);
/** Publicación vs publicación: valores, diferencia y quién gana en cada indicador. */
export function comparePosts(idA, idB, ctx, target) {
  const A = ctx.enriched.find((p) => p.id === idA), B = ctx.enriched.find((p) => p.id === idB); if (!A || !B) return;
  const head = (x) => `<div class="pc-head">${thumb(x)}<div><b>${esc(x.title)}</b><div class="rank-sub">${platBadge(x.platform)} <span>${esc(accountOf(ctx.state, x.account_id)?.handle || '')}</span></div><div class="rank-sub"><span>${fmtDate(x.published_at)}${x.published_time ? ` · ${x.published_time}` : ''}</span><span>· ${esc(FORMATS[x.format] || '—')}</span><span>· ${esc(FUNNEL[x.funnel_stage] || 'Sin etapa')}</span></div><div class="rank-sub"><span>${esc(creatorName(ctx.state, x.creator_id))}</span> ${perfPill(x)}</div>${openLink(x)}</div></div>`;
  const rows = CMP_ROWS.map(([k, l, kind]) => {
    const a = valOf(A, k), b = valOf(B, k);
    if (!isNum(a) && !isNum(b)) return '';
    const win = isNum(a) && isNum(b) && a !== b ? (a > b ? 'a' : 'b') : '';
    const diff = !(isNum(a) && isNum(b)) ? '—' : kind === 'vs' ? `${a >= b ? '+' : '−'}${fmt(Math.abs(a - b) * 100, 'int')} pts` : b ? `${a >= b ? '+' : '−'}${fmt(Math.abs(a / b - 1) * 100, 'int')} %` : '—';
    const f = (v) => (kind === 'vs' ? `${v >= 1 ? '+' : '−'}${fmt(Math.abs((v - 1) * 100), 'int')} %` : fmt(v, kind));
    return `<tr><td>${l}</td><td class="r ${win === 'a' ? 'win' : ''}">${isNum(a) ? f(a) : NA}</td><td class="r ${win === 'b' ? 'win' : ''}">${isNum(b) ? f(b) : NA}</td><td class="r ${isNum(a) && isNum(b) && a !== b ? (a > b ? 'up' : 'down') : 'muted'}">${diff}</td></tr>`;
  }).join('');
  const warn = A.platform !== B.platform ? '<p class="small muted">Plataformas distintas: compare sobre todo "vs su promedio"; las cifras absolutas no son equivalentes.</p>' : A.format === 'historia' || B.format === 'historia' ? (A.format !== B.format ? '<p class="small muted">Historia vs publicación de feed: duran distinto, compare con cautela.</p>' : '') : '';
  const html = `<div class="pc-grid">${head(A)}<div class="pc-vs">vs</div>${head(B)}</div>${warn}
    <table class="pc-table"><thead><tr><th>Indicador</th><th class="r">A</th><th class="r">B</th><th class="r">A vs B</th></tr></thead><tbody>${rows}</tbody></table>`;
  if (target) { target.innerHTML = html; return; }
  const m = modal(`<div class="modal-head"><h2>Publicación vs publicación</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>${html}`, { wide: true });
}

/** Análisis de IA (opcional). Corre en el servidor (Edge Function post-analyzer); nunca en el navegador. */
function aiPanel(box, x) {
  const head = `<div class="ai-head">${ICONS.spark}<b>Análisis IA</b><span class="badge">opcional · recomendación</span></div>`;
  if (store.mode !== 'supabase') { box.innerHTML = `${head}<p class="small muted">Disponible al conectar Supabase y configurar la clave de IA en el servidor. Aquí no se simula.</p>`; return; }
  if (x.source === 'demo') { box.innerHTML = `${head}<p class="small muted">No se analizan publicaciones DEMO.</p>`; return; }
  box.innerHTML = `${head}<div id="aiOut"><button class="btn sm" id="aiRun">${ICONS.spark}<span>Analizar esta publicación</span></button></div>`;
  const out = box.querySelector('#aiOut');
  const show = (r, meta) => {
    const L = (t, a) => (a?.length ? `<div><h4>${t}</h4><ul>${a.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>` : '');
    out.innerHTML = `<p class="ai-sum">${esc(r.resumen || '')}</p><div class="ai-cols">${L('Funcionó', r.fortalezas)}${L('A mejorar', r.debilidades)}${L('Probar en la próxima', r.recomendaciones)}</div>
      <p class="small muted">Generado por IA con las métricas de esta publicación y la mediana de su cuenta${meta ? ` · ${esc(meta)}` : ''}. Confianza: ${esc(r.confianza || '—')}. Es una hipótesis para probar, no una conclusión.</p>
      <button class="btn ghost sm" id="aiRun">Volver a analizar</button>`;
    out.querySelector('#aiRun').onclick = run;
  };
  const run = async () => {
    out.innerHTML = '<p class="small muted">Analizando…</p>';
    try {
      const { data, error } = await store.supabase.functions.invoke('post-analyzer', { body: { post_id: x.id } });
      if (error || data?.error) throw new Error(data?.error || error.message);
      show(data.result, `${fmtDate(data.created_at.slice(0, 10))} · ${data.model}`);
    } catch (e) { out.innerHTML = `<p class="small" style="color:var(--down)">No se pudo analizar: ${esc(e.message)}</p>`; }
  };
  out.querySelector('#aiRun').onclick = run;
  store.supabase.from('post_ai_analyses').select('result,created_at,model').eq('post_id', x.id).order('created_at', { ascending: false }).limit(1)
    .then(({ data }) => { if (data?.[0]) show(data[0].result, `${fmtDate(data[0].created_at.slice(0, 10))} · ${data[0].model}`); });
}
export function bindPostClicks(el, ctx) {
  el.addEventListener('click', (e) => { if (e.target.closest('[data-ext]')) return; const r = e.target.closest('[data-post]'); if (r) { e.preventDefault(); openPost(r.dataset.post, ctx); } });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const r = e.target.closest('[data-post]'); if (r) openPost(r.dataset.post, ctx); } });
}
export function bindTabs(el, name, onChange) {
  el.querySelector(`[data-tabs="${name}"]`)?.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) onChange(b.dataset.tab); });
}
export function legendHtml(items) { return `<div class="legend">${items.map(([l, c]) => `<span><i class="dot" style="background:${c}"></i>${esc(l)}</span>`).join('')}</div>`; }
export { PLAT_COLOR, PLATFORMS, fmtCompact };

// Visor del arte a pantalla completa (clic en cualquier [data-zoom]).
if (!globalThis.__zoomBound) {
  globalThis.__zoomBound = true;
  document.addEventListener('click', (e) => {
    const z = e.target.closest('[data-zoom]'); if (!z) return; e.preventDefault(); e.stopPropagation();
    const d = document.createElement('div'); d.className = 'lightbox'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Arte en grande');
    d.innerHTML = `<img src="${esc(z.dataset.zoom)}" alt="" referrerpolicy="no-referrer"><button class="btn" aria-label="Cerrar">✕ Cerrar</button>`;
    const close = () => { d.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
    d.addEventListener('click', close); document.addEventListener('keydown', onKey, true); document.body.appendChild(d);
  }, true);
}
