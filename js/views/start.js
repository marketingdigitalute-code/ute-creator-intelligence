// Inicio para directivos: qué revisar primero, y cola para etiquetar publicaciones.
import { esc, fmtCompact, fmtDate, isNum, ICONS, thumb, platBadge, toast } from '../ui/components.js';
import { filterPosts, FUNNEL, FORMATS } from '../core/analytics.js';
import { store } from '../core/store.js';
import { bindPostClicks, perfPill } from './shared.js';

import { updateView } from './update.js';

// Inicio: cómo cargar y actualizar los datos (automático por API o manual con informes).
export const start = {
  render(ctx) { return updateView.render(ctx, true); },
  after(el, ctx) { updateView.after(el, ctx); },
};

export const labeler = {
  render(ctx) {
    const s = ctx.state;
    ctx.local.lblMode ??= 'pending';
    const all = filterPosts(ctx.enriched, ctx.f, ctx.p);
    const list = (ctx.local.lblMode === 'pending' ? all.filter((x) => !x.creator_id || !x.funnel_stage) : all)
      .sort((a, b) => (b.published_at + (b.published_time || '')).localeCompare(a.published_at + (a.published_time || ''))).slice(0, 80);
    const me = store.user?.role === 'creador' ? store.user.creator_id : null;
    const creators = s.creators.filter((c) => c.active !== false && (!me || c.id === me));
    const pend = all.filter((x) => !x.creator_id || !x.funnel_stage).length;
    return `<div class="page-head"><div><h1>Etiquetar publicaciones</h1><p>Asigne quién hizo cada publicación y para qué etapa del embudo. Se guarda al elegir.</p></div>
      <div class="row"><div class="seg"><button data-lm="pending" class="${ctx.local.lblMode === 'pending' ? 'on' : ''}">Pendientes (${pend})</button><button data-lm="all" class="${ctx.local.lblMode === 'all' ? 'on' : ''}">Todas (${all.length})</button></div></div></div>
      ${list.length ? `<div class="lbl-list">${list.map((x) => `<div class="lbl-row" data-row="${esc(x.id)}">
        <button class="lbl-main" data-post="${esc(x.id)}">${thumb(x)}<div><div class="rank-title">${esc(x.title)}</div><div class="rank-sub">${platBadge(x.platform)}<span><b>${esc((s.accounts.find((a) => a.id === x.account_id) || {}).handle || '')}</b></span><span>${fmtDate(x.published_at)}${x.published_time ? ` ${x.published_time}` : ''}</span><span>· ${esc(FORMATS[x.format] || '')}</span> ${perfPill(x)}</div></div></button>
        <div class="lbl-metrics"><span title="Compartidos y envíos">↗ ${isNum(x.m.shares) ? fmtCompact(x.m.shares) : '—'}</span><span title="Guardados">🔖 ${isNum(x.m.saves) ? fmtCompact(x.m.saves) : '—'}</span><span title="Alcance">👁 ${isNum(x.m.reach) ? fmtCompact(x.m.reach) : '—'}</span></div>
        <select class="input sm ${x.creator_id ? '' : 'need'}" data-lc="${esc(x.id)}" aria-label="Creador"><option value="">Creador…</option>${creators.map((c) => `<option value="${esc(c.id)}" ${c.id === x.creator_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <select class="input sm ${x.funnel_stage ? '' : 'need'}" data-lf="${esc(x.id)}" aria-label="Etapa del embudo"><option value="">Etapa…</option>${Object.entries(FUNNEL).map(([k, l]) => `<option value="${k}" ${k === x.funnel_stage ? 'selected' : ''}>${l}</option>`).join('')}</select>
      </div>`).join('')}</div>${list.length === 80 ? '<p class="small muted">Se muestran las 80 más recientes. Acote el periodo para ver más.</p>' : ''}`
      : `<div class="card empty"><h3>Todo etiquetado en este periodo ✓</h3><p>Siga con los <a href="#contenido">rankings</a> o el <a href="#creadores">resumen por creador</a>.</p></div>`}
      ${!creators.length ? '<p class="small muted">No hay creadores registrados. Agréguelos en Configuración › Creadores.</p>' : ''}`;
  },
  after(el, ctx) {
    bindPostClicks(el, ctx);
    el.querySelectorAll('[data-lm]').forEach((b) => b.addEventListener('click', () => { ctx.local.lblMode = b.dataset.lm; ctx.rerender(); }));
    el.addEventListener('change', async (e) => {
      const id = e.target.dataset.lc || e.target.dataset.lf; if (!id) return;
      const row = el.querySelector(`[data-row="${CSS.escape(id)}"]`);
      const c = row.querySelector('[data-lc]').value || null, f = row.querySelector('[data-lf]').value || null;
      try {
        await store.classifyPost(id, c, f);
        e.target.classList.toggle('need', !e.target.value);
        row.classList.add('saved'); setTimeout(() => row.classList.remove('saved'), 900);
        if (c && f && ctx.local.lblMode === 'pending') { row.classList.add('done'); }
      } catch (err) { toast(err.message, 'err'); }
    });
  },
};
