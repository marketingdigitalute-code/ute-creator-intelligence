// Comparador de periodos + Históricos
import { section, esc, table, note, isNum, fmt, ICONS, empty, fmtDate, tabs, sourceBadge, confirmBox, toast, platBadge, PLAT_COLOR } from '../ui/components.js';
import { lineChart, barChart } from '../ui/charts.js';
import { executiveKpis, monthlySeries, PLATFORMS, filterPosts, postStats, groupStats } from '../core/analytics.js';
import { delta, fmtSigned, resolvePeriod, previousPeriod, yearAgo, monthLabel, daysBetween } from '../core/metrics.js';
import { store } from '../core/store.js';
import { pageHead, unitName, creatorName, bindTabs, periodTxt, pickPost, comparePosts } from './shared.js';

const ROWS = [
  ['Seguidores al cierre', (k) => k.com.end, 'int'], ['Crecimiento neto', (k) => k.com.net, 'int'], ['Crecimiento %', (k) => k.com.pct, 'pct'],
  ['Publicaciones', (k) => k.ps.n, 'int'], ['Creadores activos', (k) => k.ps.creators, 'int'], ['Alcance acumulado', (k) => k.ps.reach, 'int'],
  ['Alcance por publicación (mediana)', (k) => k.ps.reach_med, 'int'], ['Reproducciones', (k) => k.ps.views, 'int'], ['Interacciones', (k) => k.ps.interactions, 'int'],
  ['Compartidos', (k) => k.ps.shares, 'int'], ['Guardados', (k) => k.ps.saves, 'int'], ['Engagement por alcance', (k) => k.ps.er, 'pct'],
  ['Clics', (k) => k.ps.clicks, 'int'], ['Leads', (k) => k.ps.leads, 'int'],
];

export const compare = {
  render(ctx) {
    ctx.local.cmpMode ??= 'prev';
    const modeTabs = tabs('cmode', [['prev', 'Periodo anterior'], ['yoy', 'Año anterior'], ['custom', 'Dos periodos'], ['posts', 'Post vs post'], ['accs', 'Cuenta vs cuenta']], ctx.local.cmpMode);
    if (ctx.local.cmpMode === 'posts') {
      const pa = ctx.enriched.find((x) => x.id === ctx.local.postA), pb = ctx.enriched.find((x) => x.id === ctx.local.postB);
      const slot = (k, x) => `<button class="btn ${x ? '' : 'primary'}" data-pickslot="${k}">${x ? `${k}: ${esc(x.title.slice(0, 40))}${x.title.length > 40 ? '…' : ''}` : `Elegir publicación ${k}`}</button>`;
      return `${pageHead('Comparador', 'Compare dos publicaciones cualesquiera: valores, diferencia y su índice frente a su propia cuenta.', ctx)}
        <div class="card" style="margin-bottom:14px"><div class="row between">${modeTabs}</div><div class="row" style="margin-top:12px">${slot('A', pa)}<b class="muted">vs</b>${slot('B', pb)}${pa && pb ? '<button class="btn ghost sm" id="swapAB" title="Intercambiar">⇄</button>' : ''}</div></div>
        <div class="card" id="pcOut">${pa && pb ? '' : '<p class="muted">Elija dos publicaciones. También puede abrir cualquier publicación y usar "Comparar con otra".</p>'}</div>`;
    }
    const A = ctx.local.cmpMode === 'custom' && ctx.local.pA ? ctx.local.pA : ctx.p;
    const B = ctx.local.cmpMode === 'yoy' ? yearAgo(A) : ctx.local.cmpMode === 'custom' && ctx.local.pB ? ctx.local.pB : previousPeriod(A);
    const kA = executiveKpis(ctx.state, ctx.f, A, ctx.enriched), kB = executiveKpis(ctx.state, ctx.f, B, ctx.enriched);
    const lenA = daysBetween(A.from, A.to), lenB = daysBetween(B.from, B.to);
    return `${pageHead('Comparador', 'Compare dos periodos cualesquiera con los mismos filtros.', ctx)}
      <div class="card" style="margin-bottom:14px"><div class="row between">${modeTabs}</div>
        ${ctx.local.cmpMode === 'custom' ? `<div class="grid g2" style="margin-top:12px"><div class="row"><b>A</b><input type="date" class="input" style="width:auto" id="aF" value="${A.from}"><input type="date" class="input" style="width:auto" id="aT" value="${A.to}"></div><div class="row"><b>B</b><input type="date" class="input" style="width:auto" id="bF" value="${B.from}"><input type="date" class="input" style="width:auto" id="bT" value="${B.to}"></div></div><button class="btn sm" id="applyAB" style="margin-top:10px">Comparar</button>` : ''}
        <div class="row" style="margin-top:12px"><span class="badge" style="background:#E9EEF8;color:#0F4495">A: ${periodTxt(A)} (${lenA + 1} días)</span><span class="badge" style="background:#FCEDE4;color:#A5532A">B: ${periodTxt(B)} (${lenB + 1} días)</span></div>
        ${lenA !== lenB ? '<div class="banner warn" style="margin-top:12px">Los periodos tienen distinta duración. Los totales (alcance, publicaciones) no son comparables; use los indicadores por publicación y los porcentajes.</div>' : ''}</div>
      <div class="card"><div class="table-wrap"><table><thead><tr><th>Indicador</th><th class="r">A</th><th class="r">B</th><th class="r">Diferencia (A − B)</th><th class="r">Variación</th></tr></thead><tbody>
        ${ROWS.map(([l, g, kind]) => { const d = delta(g(kA), g(kB)); return `<tr><td>${l}</td><td class="r">${isNum(g(kA)) ? fmt(g(kA), kind) : '<span class="na">No disponible</span>'}</td><td class="r">${isNum(g(kB)) ? fmt(g(kB), kind) : '<span class="na">No disponible</span>'}</td><td class="r">${isNum(d.abs) ? fmtSigned(d.abs, kind === 'pct' ? 'dec' : 'int') + (kind === 'pct' ? ' pp' : '') : '—'}</td><td class="r">${isNum(d.pct) ? `<span class="trend ${d.trend === 'up' ? 'up' : d.trend === 'down' ? 'down' : 'flat'}">${fmtSigned(d.pct, 'pct')}</span>` : '—'}</td></tr>`; }).join('')}
      </tbody></table></div>${note('Ejemplo de lectura: si el alcance acumulado sube pero el alcance por publicación baja, el aumento se debe a publicar más, no a que cada contenido funcione mejor.')}</div>
      ${section('Por plataforma', '', `<div class="card"><div class="chart"><canvas id="abPlat"></canvas></div></div>`)}`;
  },
  after(el, ctx) {
    bindTabs(el, 'cmode', (t) => { if (t === 'accs') { ctx.go('consulta'); return; } ctx.local.cmpMode = t; if (t === 'custom' && !ctx.local.pA) { ctx.local.pA = ctx.p; ctx.local.pB = previousPeriod(ctx.p); } ctx.rerender(); });
    if (ctx.local.cmpMode === 'posts') {
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-pickslot]'); if (!b) return;
        const k = b.dataset.pickslot; const other = k === 'A' ? ctx.local.postB : ctx.local.postA;
        const id = await pickPost(ctx, other, `Elegir publicación ${k}`); if (id) { ctx.local['post' + k] = id; ctx.rerender(); }
      });
      el.querySelector('#swapAB')?.addEventListener('click', () => { [ctx.local.postA, ctx.local.postB] = [ctx.local.postB, ctx.local.postA]; ctx.rerender(); });
      if (ctx.local.postA && ctx.local.postB) comparePosts(ctx.local.postA, ctx.local.postB, ctx, el.querySelector('#pcOut'));
      return;
    }
    el.querySelector('#applyAB')?.addEventListener('click', () => {
      const v = (id) => el.querySelector(id).value;
      if (v('#aF') > v('#aT') || v('#bF') > v('#bT')) return toast('Revise las fechas de los periodos.', 'err');
      ctx.local.pA = { from: v('#aF'), to: v('#aT') }; ctx.local.pB = { from: v('#bF'), to: v('#bT') }; ctx.rerender();
    });
    const A = ctx.local.cmpMode === 'custom' && ctx.local.pA ? ctx.local.pA : ctx.p;
    const B = ctx.local.cmpMode === 'yoy' ? yearAgo(A) : ctx.local.cmpMode === 'custom' && ctx.local.pB ? ctx.local.pB : previousPeriod(A);
    const gA = groupStats(filterPosts(ctx.enriched, ctx.f, A), (x) => x.platform), gB = groupStats(filterPosts(ctx.enriched, ctx.f, B), (x) => x.platform);
    const pl = Object.keys(PLATFORMS);
    barChart(el.querySelector('#abPlat'), pl.map((p) => PLATFORMS[p]), [
      { label: 'A · alcance por publicación', data: pl.map((p) => gA.find((g) => g.key === p)?.reach_med ?? null), color: '#0F4495' },
      { label: 'B · alcance por publicación', data: pl.map((p) => gB.find((g) => g.key === p)?.reach_med ?? null), color: '#F0A47D' }]);
  },
};

export const history = {
  render(ctx) {
    ctx.local.hEnt ??= 'ute'; ctx.local.hMetric ??= 'followers';
    const s = ctx.state;
    const ents = ctx.local.hEnt === 'unit' ? s.units : ctx.local.hEnt === 'creator' ? s.creators : [];
    if (ents.length && !ents.some((e) => e.id === ctx.local.hId)) ctx.local.hId = ents[0].id;
    const imports = [...s.imports].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return `${pageHead('Históricos', 'Toda la información queda guardada: ninguna importación sobrescribe datos anteriores.', ctx)}
      <details class="more card glass"><summary>${ICONS.info}<span>Seguidores y métricas de publicaciones se guardan distinto</span></summary><div class="grid g2 more-body">
        <div><h3>${ICONS.users} Seguidores: valores acumulados en una fecha</h3><p class="small muted" style="margin:6px 0 0">Cada registro dice cuántos seguidores había en la fecha de corte. Para un periodo se usa el último registro, nunca la suma de meses.</p></div>
        <div><h3>${ICONS.play} Publicaciones: métricas acumuladas desde la publicación</h3><p class="small muted" style="margin:6px 0 0">Cada captura dice el total que lleva la publicación hasta esa fecha. Se usa la captura más reciente. El alcance de varias publicaciones o días no equivale a personas únicas.</p></div>
      </div></details>
      ${section('Evolución histórica completa', 'Elija qué quiere ver: toda la UTE, una unidad o un creador.', `<div class="card"><div class="row" style="margin-bottom:12px">${tabs('hEnt', [['ute', 'UTE (filtros actuales)'], ['unit', 'Una unidad'], ['creator', 'Un creador']], ctx.local.hEnt)}
        ${ents.length ? `<div class="fsel" style="min-width:260px"><label>${ctx.local.hEnt === 'unit' ? 'Unidad' : 'Creador'}</label><select id="hId">${ents.map((e) => `<option value="${esc(e.id)}" ${e.id === ctx.local.hId ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></div>` : ''}
        <div class="fsel" style="min-width:220px"><label>Indicador</label><select id="hMetric">${[['followers', 'Seguidores al cierre de mes'], ['net', 'Crecimiento neto mensual'], ['reach', 'Alcance acumulado'], ['reach_med', 'Alcance por publicación'], ['views', 'Reproducciones'], ['interactions', 'Interacciones'], ['er', 'Engagement por alcance'], ['n', 'Publicaciones']].map(([k, l]) => `<option value="${k}" ${ctx.local.hMetric === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
        <div class="chart lg"><canvas id="hChart"></canvas></div><p class="small muted" id="hNote" style="margin:10px 0 0"></p></div>`)}
      ${section('Registro de importaciones', 'Cada carga conserva fecha, periodo, fuente, plataforma, archivo, usuario y estado de validación.', imports.length ? `<div class="card">${`<div class="table-wrap"><table><thead><tr><th>Fecha de carga</th><th>Datos</th><th>Periodo de referencia</th><th>Fuente</th><th>Archivo</th><th>Usuario</th><th>Estado</th><th class="r">Filas</th><th></th></tr></thead><tbody>${imports.map((i) => `<tr><td>${fmtDate(i.created_at?.slice(0, 10))}</td><td>${esc(i.dataset)}</td><td>${i.period_from ? fmtDate(i.period_from) + ' – ' : ''}${fmtDate(i.period_to)}</td><td>${sourceBadge(i.source)} ${i.platform ? platBadge(i.platform) : ''}</td><td>${esc(i.file_name || '—')}</td><td>${esc(i.user_name || '—')}</td><td><span class="badge" title="${esc(i.notes || '')}">${esc({ validado: 'Validado', con_advertencias: 'Con advertencias', rechazado: 'Rechazado', pendiente: 'Pendiente' }[i.status] || i.status)}</span></td><td class="r">${isNum(i.rows_ok) ? `${i.rows_ok} nuevas · ${i.rows_duplicated || 0} dup. · ${i.rows_error || 0} err.` : '—'}</td><td>${store.isAdmin() && i.source !== 'demo' ? `<button class="btn sm danger" data-revert="${esc(i.id)}">Revertir</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`}${note('Revertir elimina únicamente las filas creadas por esa importación. Solo administradores.')}</div>` : empty('Sin importaciones', 'Las cargas aparecerán aquí.'))}`;
  },
  after(el, ctx) {
    bindTabs(el, 'hEnt', (t) => { ctx.local.hEnt = t; ctx.rerender(); });
    el.querySelector('#hId')?.addEventListener('change', (e) => { ctx.local.hId = e.target.value; ctx.rerender(); });
    el.querySelector('#hMetric')?.addEventListener('change', (e) => { ctx.local.hMetric = e.target.value; ctx.rerender(); });
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-revert]'); if (!b) return;
      if (!(await confirmBox('Revertir importación', 'Se eliminarán solo las filas que creó esta importación (publicaciones, capturas, seguidores o audiencias). Las cuentas y creadores creados quedan registrados. ¿Continuar?', 'Revertir', true))) return;
      try { for (const c of ['post_metrics', 'posts', 'account_snapshots', 'audiences']) await store.removeWhere(c, 'import_id', b.dataset.revert); await store.update('imports', b.dataset.revert, { status: 'rechazado', notes: 'Revertida por un administrador' }); toast('Importación revertida.', 'ok'); ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
    });
    // Rango: todo el histórico disponible
    const s = ctx.state; const dates = [...s.account_snapshots.map((x) => x.date), ...s.posts.map((x) => x.published_at)].sort();
    if (!dates.length) return;
    const all = { from: dates[0].slice(0, 8) + '01', to: dates[dates.length - 1] };
    const f = ctx.local.hEnt === 'unit' ? { platform: ctx.f.platform, unit: ctx.local.hId, creator: 'all' } : ctx.local.hEnt === 'creator' ? { platform: ctx.f.platform, unit: 'all', creator: ctx.local.hId } : ctx.f;
    const ser = monthlySeries(s, f, all, ctx.enriched);
    const k = ctx.local.hMetric;
    const labels = ser.map((x) => monthLabel(x.month));
    if (k === 'followers') {
      const ds = Object.keys(PLATFORMS).map((pl) => ({ label: PLATFORMS[pl], color: PLAT_COLOR[pl], data: ser.map((x) => x.followersByPlat[pl] ?? null) })).filter((d) => d.data.some((v) => v !== null));
      lineChart(el.querySelector('#hChart'), labels, ds);
      el.querySelector('#hNote').textContent = ds.length ? (ctx.local.hEnt === 'creator' ? 'Cuentas personales del creador.' : 'Cuentas institucionales.') : 'No hay registros de seguidores para esta selección.';
    } else if (k === 'net') barChart(el.querySelector('#hChart'), labels, [{ label: 'Crecimiento neto', data: ser.map((x) => x.net), color: '#0F4495' }]);
    else {
      lineChart(el.querySelector('#hChart'), labels, [{ label: { reach: 'Alcance acumulado', reach_med: 'Alcance por publicación', views: 'Reproducciones', interactions: 'Interacciones', er: 'Engagement por alcance', n: 'Publicaciones' }[k], data: ser.map((x) => x[k] ?? (k === 'n' ? 0 : null)), color: '#D97745' }], { kind: k === 'er' ? 'pct' : 'int', area: true });
      el.querySelector('#hNote').textContent = 'Publicaciones agrupadas por mes de publicación, con su última captura de métricas.';
    }
  },
};
