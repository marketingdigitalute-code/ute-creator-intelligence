// Engagement
import { section, tabs, esc, info, table, kpiCard, note, platBadge, PLAT_COLOR, SERIES, isNum, fmt, ICONS } from '../ui/components.js';
import { barChart, lineChart } from '../ui/charts.js';
import { filterPosts, postStats, groupStats, topN, FORMATS, PLATFORMS, unitStats, communityStats, monthlySeries } from '../core/analytics.js';
import { erFollowers, monthLabel, endOfMonth } from '../core/metrics.js';
import { pageHead, story, postRow, bindPostClicks, bindTabs, creatorName } from './shared.js';

export const engagement = {
  render(ctx) {
    ctx.local.engBy ??= 'platform';
    const posts = filterPosts(ctx.enriched, ctx.f, ctx.p), prev = filterPosts(ctx.enriched, ctx.f, ctx.prev);
    const c = postStats(posts), p = postStats(prev);
    const com = communityStats(ctx.state, ctx.f, ctx.p).total, comPrev = communityStats(ctx.state, ctx.f, ctx.prev).total;
    // Engagement por seguidores: solo interacciones de cuentas institucionales sobre sus seguidores
    const instPosts = posts.filter((x) => x.owner_type === 'institucional'), instPrev = prev.filter((x) => x.owner_type === 'institucional');
    const erF = erFollowers(postStats(instPosts).interactions, com.end), erFPrev = erFollowers(postStats(instPrev).interactions, comPrev.end);
    const dims = { platform: ['Plataforma', (x) => x.platform, (k) => PLATFORMS[k]], creator: ['Creador', (x) => x.creator_id, (k) => creatorName(ctx.state, k)], unit: ['Facultad o unidad', (x) => x.unit_id, (k) => ctx.state.units.find((u) => u.id === k)?.name || 'Sin unidad'], format: ['Formato', (x) => x.format, (k) => FORMATS[k] || k] };
    const [dimLabel, keyFn, nameFn] = dims[ctx.local.engBy];
    const groups = groupStats(posts, keyFn).sort((a, b) => (b.er ?? -1) - (a.er ?? -1));
    const mixedPlatforms = new Set(posts.map((x) => x.platform)).size > 1;
    return `${pageHead('Engagement', 'Qué tan bien conecta el contenido con quienes lo ven. Las reproducciones nunca se suman a las interacciones.', ctx)}
      <details class="more card glass" style="margin-bottom:18px"><summary>${ICONS.info}<span>Dos fórmulas de engagement: cuál usar</span></summary><div class="grid g2 more-body">
        <div><h3>Engagement por alcance ${info('er_reach')}</h3><div class="formula" style="margin-top:6px">(Me gusta + Comentarios + Compartidos + Guardados) ÷ Alcance × 100</div><p class="small muted" style="margin:6px 0 0">Fórmula principal de esta plataforma. Mide la respuesta de las personas que vieron el contenido.</p></div>
        <div><h3>Engagement por seguidores ${info('er_followers')}</h3><div class="formula" style="margin-top:6px">Interacciones ÷ Seguidores de referencia × 100</div><p class="small muted" style="margin:6px 0 0">Mide la respuesta respecto al tamaño de la comunidad. <b>No se compara</b> con el engagement por alcance: usan denominadores diferentes.</p></div>
      </div></details>
      <div class="grid g4">${[
        kpiCard({ key: 'er_reach', cur: c.er, prev: p.er, kind: 'pct', story: story('er_reach', c.er, p.er) }),
        kpiCard({ key: 'er_followers', cur: erF, prev: erFPrev, kind: 'pct', foot: `Solo publicaciones de cuentas institucionales sobre ${fmt(com.end)} seguidores al cierre.` }),
        kpiCard({ key: 'interactions', cur: c.interactions, prev: p.interactions, compact: true }),
        kpiCard({ key: 'likes', cur: c.likes, prev: p.likes, compact: true }),
        kpiCard({ key: 'comments', cur: c.comments, prev: p.comments }), kpiCard({ key: 'shares', cur: c.shares, prev: p.shares }),
        kpiCard({ key: 'saves', cur: c.saves, prev: p.saves, foot: 'Facebook no reporta guardados.' }),
        kpiCard({ label: 'Engagement típico por publicación', key: 'er_reach', cur: c.er_med, prev: p.er_med, kind: 'pct', tipExtra: 'Mediana del engagement por alcance de cada publicación (no ponderada).' }),
      ].join('')}</div>
      ${section('Engagement por dimensión', '', `<div class="card"><div style="margin-bottom:10px">${tabs('engBy', Object.entries(dims).map(([k, d]) => [k, d[0]]), ctx.local.engBy)}</div>
        ${ctx.local.engBy !== 'platform' && mixedPlatforms ? `<div class="banner warn">${ICONS.alert}<div>Este grupo mezcla plataformas. El engagement típico de TikTok, Instagram y Facebook es distinto, así que un grupo con más TikToks puede verse mejor solo por eso. Filtre una plataforma arriba para una comparación justa.</div></div>` : ''}
        <div class="chart"><canvas id="engDim"></canvas></div>
        ${table([{ key: 'k', label: dimLabel, get: (r) => nameFn(r.key) }, { key: 'n', label: 'Publicaciones', get: (r) => r.n, kind: 'int' }, { key: 'er', label: 'Engagement por alcance', get: (r) => r.er, kind: 'pct', bar: true, barColor: '#D97745' }, { key: 'er_med', label: 'Engagement típico', get: (r) => r.er_med, kind: 'pct' }, { key: 'interactions', label: 'Interacciones', get: (r) => r.interactions, kind: 'int' }, { key: 'comments', label: 'Comentarios', get: (r) => r.comments, kind: 'int' }, { key: 'shares', label: 'Compartidos', get: (r) => r.shares, kind: 'int' }, { key: 'saves', label: 'Guardados', get: (r) => r.saves, kind: 'int' }], groups)}</div>`)}
      ${section('Evolución mensual', 'Engagement ponderado de las publicaciones de cada mes, por plataforma.', `<div class="card"><div class="chart"><canvas id="engEvo"></canvas></div></div>`)}
      ${section('Ranking de publicaciones por engagement', 'Solo publicaciones con al menos 1.000 de alcance, para evitar que piezas mínimas dominen.', `<div class="card"><div class="rank">${topN(posts.filter((x) => x.m.reach >= 1000), 'er').map((x, i) => postRow(x, i, 'er', ctx)).join('') || '<p class="muted">Sin publicaciones con alcance suficiente.</p>'}</div></div>`)}`;
  },
  after(el, ctx) {
    bindTabs(el, 'engBy', (t) => { ctx.local.engBy = t; ctx.rerender(); });
    bindPostClicks(el, ctx);
    const posts = filterPosts(ctx.enriched, ctx.f, ctx.p);
    const by = ctx.local.engBy;
    const keyFn = { platform: (x) => x.platform, creator: (x) => x.creator_id, unit: (x) => x.unit_id, format: (x) => x.format }[by];
    const nameFn = { platform: (k) => PLATFORMS[k], creator: (k) => creatorName(ctx.state, k).replace(' (DEMO)', ''), unit: (k) => (ctx.state.units.find((u) => u.id === k)?.name || 'Sin unidad').replace(' (DEMO)', '').replace('Facultad de ', ''), format: (k) => FORMATS[k] || k }[by];
    const g = groupStats(posts, keyFn).filter((x) => isNum(x.er)).sort((a, b) => b.er - a.er);
    barChart(el.querySelector('#engDim'), g.map((x) => nameFn(x.key)), [{ label: 'Engagement por alcance', data: g.map((x) => x.er), backgroundColor: g.map((x, i) => (by === 'platform' ? PLAT_COLOR[x.key] : SERIES[i % SERIES.length])) }], { kind: 'pct', horizontal: g.length > 5 });
    const [y, m] = ctx.p.to.split('-').map(Number); const from = new Date(y, m - 12, 1);
    const per = { from: `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`, to: endOfMonth(y, m - 1) };
    const ds = Object.keys(PLATFORMS).filter((pl) => ctx.f.platform === 'all' || ctx.f.platform === pl).map((pl) => ({ label: PLATFORMS[pl], color: PLAT_COLOR[pl], data: monthlySeries(ctx.state, { ...ctx.f, platform: pl }, per, ctx.enriched).map((s) => s.er) }));
    lineChart(el.querySelector('#engEvo'), monthlySeries(ctx.state, ctx.f, per, ctx.enriched).map((s) => monthLabel(s.month)), ds, { kind: 'pct' });
  },
};
