// Campañas y activaciones: análisis antes / después
import { section, esc, table, note, platBadge, isNum, fmt, ICONS, empty, fmtDate, modal, toast, tabs, avatar } from '../ui/components.js';
import { campaignBeforeAfter, PLATFORMS } from '../core/analytics.js';
import { GLOSSARY } from '../core/glossary.js';
import { fmtSigned, daysBetween } from '../core/metrics.js';
import { store, uid } from '../core/store.js';
import { pageHead, unitName, creatorName, bindTabs, postRow, bindPostClicks } from './shared.js';

export const campaigns = {
  render(ctx) {
    const list = [...ctx.state.campaigns].sort((a, b) => (a.start_date < b.start_date ? 1 : -1));
    ctx.local.cmpId ??= list[0]?.id; ctx.local.cmpWin ??= '30';
    const c = list.find((x) => x.id === ctx.local.cmpId);
    const head = pageHead('Campañas', 'Registre campañas con creadores y compare los resultados antes y después. Este módulo diferencia correlación de atribución.', ctx, '<button class="btn primary" id="newCmp">Nueva campaña</button>');
    if (!list.length) return head + empty('Aún no hay campañas', 'Cree una campaña o impórtelas con la plantilla de campañas.');
    let detail = '';
    if (c) {
      const custom = ctx.local.cmpCustom;
      const r = campaignBeforeAfter(ctx.state, ctx.enriched, c, ctx.local.cmpWin, custom);
      const kindOf = (k) => (k === 'er_reach' ? 'pct' : 'int');
      detail = `
        <div class="card"><div class="row between"><div><h2>${esc(c.name)}</h2><p class="muted" style="margin:6px 0 0">${esc(c.objective || '')}</p></div><div class="row">${(c.platforms || []).map(platBadge).join(' ')}</div></div>
          <div class="kv" style="margin-top:14px"><div><span>Unidad</span><b style="font-size:14px">${esc(unitName(ctx.state, c.unit_id))}</b></div><div><span>Fechas</span><b style="font-size:14px">${fmtDate(c.start_date)} – ${fmtDate(c.end_date)}</b></div>
          <div><span>Inversión</span><b class="${isNum(c.investment) ? '' : 'na'}">${isNum(c.investment) ? fmt(c.investment, 'usd') : 'No registrada'}</b></div><div><span>Indicadores de éxito</span><b style="font-size:13px">${esc(c.success_kpis || '—')}</b></div>
          <div><span>Creadores</span><b style="font-size:13px">${(c.creator_ids || []).map((id) => esc(creatorName(ctx.state, id))).join(', ') || '—'}</b></div><div><span>Publicaciones asociadas</span><b>${r.campaignPostList.length}</b></div></div></div>
        ${section('Antes y después', '', `<div class="card"><div class="row between" style="margin-bottom:12px">${tabs('win', [['7', '7 días antes / después'], ['30', '30 días antes / después'], ['custom', 'Periodo personalizado']], ctx.local.cmpWin)}
          <span class="small muted">Antes: ${fmtDate(r.before.from)} – ${fmtDate(r.before.to)} · Después: ${fmtDate(r.after.from)} – ${fmtDate(r.after.to)}</span></div>
          ${ctx.local.cmpWin === 'custom' ? `<div class="row" style="margin-bottom:12px"><span class="small">Antes</span><input type="date" class="input" style="width:auto" id="bf" value="${r.before.from}"><input type="date" class="input" style="width:auto" id="bt" value="${r.before.to}"><span class="small">Después</span><input type="date" class="input" style="width:auto" id="af" value="${r.after.from}"><input type="date" class="input" style="width:auto" id="at" value="${r.after.to}"><button class="btn sm" id="applyCustom">Aplicar</button></div>` : ''}
          ${daysBetween(r.before.from, r.before.to) !== daysBetween(r.after.from, r.after.to) ? '<div class="banner warn">Las dos ventanas no tienen la misma duración: la comparación no es justa.</div>' : ''}
          <div class="table-wrap"><table id="baTable"><thead><tr><th>Indicador</th><th class="r">Antes</th><th class="r">Después</th><th class="r">Diferencia</th><th class="r">Variación %</th></tr></thead><tbody>
          ${r.rows.map((x) => { const k = kindOf(x.key); const cell = (v, kk = k) => (isNum(v) ? fmt(v, kk) : '<span class="na">No disponible</span>'); return `<tr><td>${esc(x.key === 'followers_net' ? 'Seguidores (variación en la ventana)' : GLOSSARY[x.key]?.name || x.key)}</td><td class="r">${cell(x.prev)}</td><td class="r">${cell(x.cur)}</td><td class="r">${isNum(x.abs) ? fmtSigned(x.abs, k === 'pct' ? 'dec' : 'int') + (k === 'pct' ? ' pp' : '') : '<span class="na">No disponible</span>'}</td><td class="r">${isNum(x.pct) ? fmtSigned(x.pct, 'pct') : '<span class="na">—</span>'}</td></tr>`; }).join('')}
          </tbody></table></div>
          <div class="banner warn" style="margin-top:12px">${ICONS.alert}<div><b>Crecimiento observado durante el periodo.</b> Un aumento durante la campaña no demuestra por sí solo que los creadores lo causaron: también influyen la temporada de admisiones, la pauta pagada u otros contenidos. ${r.attribution === 'parcial' ? 'Algunas publicaciones de la campaña tienen leads rastreados, que sí son atribuibles a esas publicaciones.' : 'No hay datos de atribución (UTM, formularios o follows por publicación) para esta campaña.'}</div></div>
          ${note('Métricas de contenido: publicaciones de la unidad y plataformas de la campaña, publicadas en cada ventana. Seguidores: requiere registros con fecha a ±3 días de los cortes; si no existen, aparece "No disponible". El engagement se compara en puntos porcentuales.')}</div>`)}
        ${section('Resultados de las publicaciones de la campaña', 'Solo publicaciones asociadas explícitamente a esta campaña: aquí sí hay relación directa.', `<div class="grid g4">${[['Alcance acumulado', r.campaignPosts.reach], ['Reproducciones', r.campaignPosts.views], ['Interacciones', r.campaignPosts.interactions], ['Leads rastreados', r.campaignPosts.leads]].map(([l, v]) => `<div class="card"><div class="kpi-name">${l}</div><div class="kpi-val ${isNum(v) ? '' : 'na'}">${isNum(v) ? fmt(v) : 'No disponible'}</div></div>`).join('')}</div>
          ${isNum(c.investment) && isNum(r.campaignPosts.leads) && r.campaignPosts.leads > 0 ? `<p class="small">Costo por lead rastreado: <b>${fmt(c.investment / r.campaignPosts.leads, 'usd')}</b> (inversión ÷ leads de publicaciones de la campaña).</p>` : ''}
          <div class="card" style="margin-top:12px"><div class="rank">${r.campaignPostList.sort((a, b) => (b.m.reach || 0) - (a.m.reach || 0)).slice(0, 10).map((x, i) => postRow(x, i, 'reach', ctx)).join('') || '<p class="muted">No hay publicaciones asociadas. Asócielas con la columna "campana" al importar.</p>'}</div></div>`)}`;
    }
    return head + `<div class="row" style="margin-bottom:16px;gap:8px">${list.map((x) => `<button class="chip ${x.id === ctx.local.cmpId ? 'on' : ''}" data-cmp="${esc(x.id)}">${esc(x.name)} · ${fmtDate(x.start_date)}</button>`).join('')}</div>` + detail;
  },
  after(el, ctx) {
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-cmp]'); if (b) { ctx.local.cmpId = b.dataset.cmp; ctx.rerender(); } });
    bindTabs(el, 'win', (t) => { ctx.local.cmpWin = t; if (t !== 'custom') ctx.local.cmpCustom = null; ctx.rerender(); });
    bindPostClicks(el, ctx);
    el.querySelector('#applyCustom')?.addEventListener('click', () => {
      const v = (id) => el.querySelector(id).value;
      if (v('#bf') > v('#bt') || v('#af') > v('#at')) return toast('Revise las fechas: el inicio debe ser anterior al fin.', 'err');
      ctx.local.cmpCustom = { before: { from: v('#bf'), to: v('#bt') }, after: { from: v('#af'), to: v('#at') } }; ctx.rerender();
    });
    el.querySelector('#newCmp')?.addEventListener('click', () => campaignForm(ctx));
  },
};

function campaignForm(ctx) {
  const s = ctx.state;
  const m = modal(`<div class="modal-head"><h2>Nueva campaña</h2><button class="btn ghost" data-close aria-label="Cerrar">${ICONS.x}</button></div>
    <form class="form" id="cf">
      <div class="field"><label for="cn">Nombre</label><input class="input" id="cn" required></div>
      <div class="field"><label for="co">Objetivo</label><input class="input" id="co" placeholder="Ej.: Captación de aspirantes de pregrado"></div>
      <div class="grid g2"><div class="field"><label for="cu">Facultad o unidad</label><select class="input" id="cu">${s.units.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="ci">Inversión (US$)</label><input class="input" id="ci" type="number" min="0" step="1" placeholder="Opcional"><span class="hint">Déjelo vacío si no hubo inversión registrada.</span></div></div>
      <div class="grid g2"><div class="field"><label for="cs">Inicio</label><input class="input" id="cs" type="date" required></div><div class="field"><label for="ce">Fin</label><input class="input" id="ce" type="date" required></div></div>
      <div class="field"><label>Plataformas</label><div class="row">${Object.entries(PLATFORMS).map(([k, l]) => `<label class="check"><input type="checkbox" name="pl" value="${k}" checked> ${l}</label>`).join('')}</div></div>
      <div class="field"><label>Creadores participantes</label><div class="chips">${s.creators.map((c) => `<label class="check" style="margin-right:10px"><input type="checkbox" name="cr" value="${esc(c.id)}"> ${esc(c.name)}</label>`).join('')}</div></div>
      <div class="field"><label for="ck">Indicadores de éxito</label><input class="input" id="ck" placeholder="Ej.: Leads ≥ 500 · Clics ≥ 3.000"></div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary" type="submit">Guardar campaña</button></div>
    </form>`, { wide: true });
  m.el.querySelector('#cf').onsubmit = async (e) => {
    e.preventDefault(); const v = (id) => m.el.querySelector(id).value;
    if (v('#ce') < v('#cs')) return toast('La fecha de fin debe ser posterior al inicio.', 'err');
    const rec = { id: uid('cmp'), name: v('#cn').trim(), objective: v('#co').trim() || null, unit_id: v('#cu'), start_date: v('#cs'), end_date: v('#ce'),
      platforms: [...m.el.querySelectorAll('[name=pl]:checked')].map((x) => x.value), creator_ids: [...m.el.querySelectorAll('[name=cr]:checked')].map((x) => x.value),
      investment: v('#ci') === '' ? null : Number(v('#ci')), success_kpis: v('#ck').trim() || null, source: 'manual' };
    try { await store.insert('campaigns', [rec]); ctx.local.cmpId = rec.id; m.close(); toast('Campaña guardada.', 'ok'); ctx.rerender(); } catch (err) { toast(`No se pudo guardar: ${err.message}`, 'err'); }
  };
}
