// Tutorial "Actualizar datos": estado de cada cuenta y los dos caminos para mantener la base al día:
// automático (API de Meta y TikTok vía Supabase) o manual (exportar reportes y usar la carga rápida).
// El avance de cada paso se marca y queda guardado en este navegador.
import { esc, ICONS, platBadge, fmtDate } from '../ui/components.js';
import { store } from '../core/store.js';

const LS = 'uteci.tutorial.v1';
const loadDone = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
const saveDone = (d) => { try { localStorage.setItem(LS, JSON.stringify(d)); } catch { /* sin almacenamiento */ } };
const ext = (url, label) => `<a href="${url}" target="_blank" rel="noopener" class="tlink">${ICONS.link}<span>${label}</span></a>`;
const code = (txt) => `<pre class="tcode"><code>${esc(txt)}</code></pre>`;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// [id, título, detalle (html)]
const AUTO = [
  ['Base compartida (una vez)', [
    ['a_sb1', 'Crear el proyecto en Supabase', `Es la base de datos del equipo. ${ext('https://supabase.com/dashboard', 'Abrir Supabase')} Guía: <code>docs/INSTALACION.md</code>.`],
    ['a_sb2', 'Crear tablas y seguridad', 'SQL Editor › pegar <code>supabase/schema.sql</code> › Run. Crea las tablas con roles (admin / analista).'],
    ['a_sb3', 'Conectar la app', 'Copie Project URL y anon key en <code>js/config.js</code>. <b>Nunca</b> la service_role key.'],
  ]],
  ['Meta: Instagram y Facebook de todas las facultades', [
    ['a_m1', 'Confirmar que las cuentas están en el Business Manager de la UTE', `Páginas de Facebook e Instagram profesionales de cada facultad deben estar como activos (propios o compartidos como socio). ${ext('https://business.facebook.com/settings', 'Configuración del negocio')}`],
    ['a_m2', 'Crear la app de Meta (tipo Empresa)', `${ext('https://developers.facebook.com/apps', 'Meta for Developers › Mis apps')} Asóciela al Business Manager de la UTE.`],
    ['a_m3', 'Crear un usuario del sistema y asignarle todas las cuentas', 'Configuración del negocio › Usuarios › Usuarios del sistema › Agregar. Asígnele las Páginas, los Instagram y la app.'],
    ['a_m4', 'Generar el token', 'Permisos: <code>instagram_basic</code>, <code>instagram_manage_insights</code>, <code>pages_show_list</code>, <code>pages_read_engagement</code>, <code>read_insights</code>, <code>business_management</code>.'],
    ['a_m5', 'Guardar el token en Supabase desde su terminal', `${code('supabase secrets set META_ACCESS_TOKEN=<token>\nsupabase functions deploy meta-sync')}<span class="warn-t">No lo pegue en chats, correos ni en esta página.</span>`],
    ['a_m6', 'Obtener los IDs de cada cuenta', `${ext('https://developers.facebook.com/tools/explorer', 'Explorador de la API Graph')} Consulta: <code>me/accounts?fields=id,name,instagram_business_account</code>.`],
    ['a_m7', 'Pegar los IDs y activar "Sincronizar por API"', 'Configuración › Cuentas › Editar cada cuenta. <a href="#configuracion">Ir a Configuración</a>'],
  ]],
  ['TikTok', [
    ['a_t1', 'Cuenta de TikTok como Business Account', 'En la app de TikTok › Configuración › Cuenta › cambiar a cuenta de empresa.'],
    ['a_t2', 'Crear la app de desarrollador y pedir el permiso "TikTok Accounts"', `${ext('https://business-api.tiktok.com/portal', 'TikTok API for Business')} TikTok revisa la app (suele tardar días).`],
    ['a_t3', 'Guardar las credenciales en Supabase desde su terminal', code('supabase secrets set TIKTOK_APP_ID=<id> TIKTOK_APP_SECRET=<secret>\nsupabase secrets set TIKTOK_REDIRECT_URI=https://<PROJECT_REF>.supabase.co/functions/v1/tiktok-auth\nsupabase secrets set TIKTOK_STATE=<cadena aleatoria>\nsupabase functions deploy tiktok-sync\nsupabase functions deploy tiktok-auth --no-verify-jwt')],
    ['a_t4', 'Autorizar cada cuenta de TikTok (una vez)', 'Abrir el enlace de autorización del portal con <code>&state=&lt;TIKTOK_STATE&gt;</code>. Copie el <code>open_id</code> y péguelo en Configuración › Cuentas.'],
  ]],
  ['Que corra solo cada día', [
    ['a_c1', 'Activar la programación diaria', 'Database › Extensions: active <code>pg_cron</code> y <code>pg_net</code>. Ejecute <code>supabase/cron.sql</code> con su PROJECT_REF. Corre a las 06:00 (Ecuador) y las historias de Instagram cada 4 horas.'],
    ['a_c2', 'Primera prueba', 'Configuración › Integraciones › "Sincronizar ahora". Revise que las cuentas aparezcan al día en la tabla de arriba.'],
  ]],
];
const MANUAL = [
  ['Cada mes, el mismo día (≈ 20–30 min)', [
    ['m1', 'Instagram y Facebook: exportar publicaciones', `${ext('https://business.facebook.com/latest/insights/content', 'Meta Business Suite › Estadísticas › Contenido')} Elija la cuenta y el rango del mes › Exportar (CSV o Excel). Repita por cada cuenta de facultad.`],
    ['m2', 'TikTok: exportar videos', `${ext('https://www.tiktok.com/tiktokstudio/analytics', 'TikTok Studio › Analíticas')} Descargue los datos. TikTok guarda solo 60 días: no se salte meses.`],
    ['m3', 'Nombrar cada archivo con la cuenta', 'Ejemplo: <code>salud_instagram.csv</code>, <code>ute_tiktok.csv</code>. Así la app reconoce la cuenta sola.'],
    ['m4', 'Seguidores a fin de mes', 'Anote seguidores de cada cuenta (o use la plantilla de "Seguidores históricos"). Alimenta el crecimiento del Dashboard.'],
    ['m5', 'Soltar todos los archivos en la carga rápida', '<button class="btn sm primary" id="tBatch">Abrir carga rápida</button> Fecha de corte = día de descarga. Validar todo › Guardar todo.'],
    ['m6', 'Revisar el calendario y etiquetar', 'Asigne creador y etapa a lo nuevo. <a href="#etiquetar">Ir a Etiquetar</a>'],
  ]],
];

function freshness(s) {
  const today = new Date().toISOString().slice(0, 10);
  return s.accounts.map((a) => {
    let lp = null, ls = null;
    for (const p of s.posts) if (p.account_id === a.id && (!lp || p.published_at > lp)) lp = p.published_at;
    for (const x of s.account_snapshots) if (x.account_id === a.id && (!ls || x.date > ls)) ls = x.date;
    const last = [lp, ls].filter(Boolean).sort().pop() || null;
    const age = last ? daysBetween(last, today) : null;
    return { a, lp, ls, age, state: !last ? 'sin' : age <= 7 ? 'ok' : age <= 35 ? 'warn' : 'bad' };
  }).sort((x, y) => (y.age ?? 9999) - (x.age ?? 9999));
}
export function freshSummary(s) {
  const f = freshness(s);
  return { total: f.length, late: f.filter((r) => r.state === 'bad' || r.state === 'sin').length, api: s.accounts.filter((a) => a.api_enabled).length };
}

function homeSteps(ctx, rows) {
  const s = ctx.state;
  const late = rows.filter((r) => r.state === 'bad' || r.state === 'sin').length;
  const ref = s.posts.reduce((m, x) => (x.published_at > m ? x.published_at : m), '');
  const from = ref ? new Date(Date.parse(ref) - 90 * 864e5).toISOString().slice(0, 10) : '';
  const recent = s.posts.filter((x) => x.published_at >= from);
  const lab = recent.filter((x) => x.creator_id && x.funnel_stage).length;
  const labPct = recent.length ? Math.round((lab / recent.length) * 100) : 0;
  let goals = 0; try { goals = (JSON.parse(localStorage.getItem('uteci.goals.v1')) || []).length; } catch { /* */ }
  const steps = [
    [s.posts.length > 0 && late === 0, 'Cargar datos', s.posts.length ? `${rows.length} cuentas · ${late ? `${late} atrasadas` : 'todas al día'}` : 'Aún no hay datos', '<button class="btn sm primary" id="tBatch">Carga rápida</button>'],
    [recent.length > 0 && labPct >= 90, 'Etiquetar', recent.length ? `${labPct} % con creador y etapa` : 'Sin publicaciones', '<a class="btn sm" href="#etiquetar">Etiquetar</a>'],
    [goals > 0, 'Fijar metas', goals ? `${goals} meta(s) activas` : 'Sin metas', '<a class="btn sm" href="#metas">Metas</a>'],
    [null, 'Ver resultados', 'Dashboard e Insights', '<a class="btn sm primary" href="#dashboard">Dashboard</a> <a class="btn sm ghost" href="#insights">Insights</a>'],
  ];
  return `<div class="home-hero"><h1>Empiece aquí</h1><p>Cuatro pasos. Lo hecho se marca solo.</p></div>
    <div class="hsteps">${steps.map(([ok, t, st, btn], i) => `<div class="hstep ${ok ? 'ok' : ''}"><i>${ok ? '✓' : i + 1}</i><b>${t}</b><span>${esc(st)}</span><div class="row">${btn}</div></div>`).join('')}</div>`;
}

export const updateView = {
  render(ctx, home = false) {
    const s = ctx.state; const done = loadDone();
    ctx.local.tPath ??= s.accounts.some((a) => a.api_enabled) ? 'auto' : 'manual';
    const rows = freshness(s);
    const st = { ok: ['Al día', 'ok'], warn: ['Este mes', 'warn'], bad: ['Atrasada', 'bad'], sin: ['Sin datos', 'bad'] };
    const groups = ctx.local.tPath === 'auto' ? AUTO : MANUAL;
    const all = groups.flatMap((g) => g[1]); const n = all.filter(([id]) => done[id]).length;
    const runs = [...s.sync_runs].sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
    const head = home ? homeSteps(ctx, rows) + `<h2 class="hsub">¿Cómo cargar los datos?</h2>` : `<div class="page-head"><div><h1>Actualizar datos</h1><p>Cómo cargar o actualizar la base: automático por API o manual con archivos.</p></div></div>`;
    const tableHtml = `<div class="card"><div class="table-wrap"><table><thead><tr><th>Cuenta</th><th>Facultad / unidad</th><th>Cómo se actualiza</th><th>Última publicación</th><th>Últimos seguidores</th><th>Estado</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td>${platBadge(r.a.platform)} ${esc(r.a.handle)}</td><td class="small">${esc((s.units.find((u) => u.id === r.a.unit_id)?.name || '—').replace(' (DEMO)', ''))}</td><td class="small">${r.a.api_enabled ? 'API automática' : 'Manual'}</td><td class="small">${r.lp ? fmtDate(r.lp) : '—'}</td><td class="small">${r.ls ? fmtDate(r.ls) : '—'}</td><td><span class="gstat ${st[r.state][1]}">${st[r.state][0]}${r.age !== null && r.state !== 'ok' ? ` · ${r.age} días` : ''}</span></td></tr>`).join('')}
        </tbody></table></div></div>`;
    return `${head}
      ${home ? '' : `<div class="upd-status">
        <div class="card"><span class="small muted">Dónde se guardan</span><b>${store.mode === 'supabase' ? 'Supabase (compartido)' : 'Solo este navegador'}</b>${store.mode === 'supabase' ? '' : '<span class="small down">Para el equipo y para lo automático se necesita Supabase.</span>'}</div>
        <div class="card"><span class="small muted">Cuentas por API</span><b>${s.accounts.filter((a) => a.api_enabled).length} de ${s.accounts.length}</b><span class="small muted">${runs[0] ? `Última sincronización ${fmtDate(runs[0].started_at.slice(0, 10))}` : 'Sin sincronizaciones aún'}</span></div>
        <div class="card"><span class="small muted">Cuentas atrasadas (+35 días)</span><b class="${rows.some((r) => r.state === 'bad' || r.state === 'sin') ? 'down' : 'up'}">${rows.filter((r) => r.state === 'bad' || r.state === 'sin').length}</b><span class="small muted">de ${rows.length} cuentas oficiales</span></div>
      </div>`}

      <div class="tpath">
        <button class="tp ${ctx.local.tPath === 'auto' ? 'on' : ''}" data-tp="auto">${ICONS.plug}<div><b>Automático (API)</b><small>Una vez y luego solo, cada día.</small></div></button>
        <button class="tp ${ctx.local.tPath === 'manual' ? 'on' : ''}" data-tp="manual">${ICONS.upload}<div><b>Manual (archivos)</b><small>Funciona hoy. Archivos una vez al mes.</small></div></button>
      </div>
      ${home ? `<details class="card tut tut-fold" ${ctx.local.tOpen ? 'open' : ''}><summary><b>Ver los ${all.length} pasos</b> · ${n} hechos</summary>` : '<div class="card tut">'}
        <div class="row between"><b>${ctx.local.tPath === 'auto' ? 'Configuración automática' : 'Rutina mensual'} · ${n} de ${all.length} pasos</b><div class="row"><div class="tprog"><i style="width:${Math.round((n / all.length) * 100)}%"></i></div><button class="btn ghost sm" id="tReset">Reiniciar</button></div></div>
        ${groups.map(([title, steps]) => `<h3 class="tg">${title}</h3><ol class="tsteps">${steps.map(([id, t, d]) => `<li class="${done[id] ? 'done' : ''}"><label class="tchk"><input type="checkbox" data-tstep="${id}" ${done[id] ? 'checked' : ''}><span></span></label><div><b>${t}</b><div class="small">${d}</div></div></li>`).join('')}</ol>`).join('')}
        ${ctx.local.tPath === 'auto' ? '<p class="small muted">(probable) Meta y TikTok pueden pedir revisión de la app; mientras tanto use el camino manual. Los tokens van solo como secretos de Supabase, nunca en el navegador.</p>' : '<p class="small muted">Reimportar el mismo archivo no duplica: se detecta y se omite. Vacío = No disponible; 0 = cero.</p>'}
      ${home ? '</details>' : '</div>'}

      ${rows.length ? (home ? `<details class="card upd-more"><summary><b>Estado de cada cuenta</b> · ${rows.filter((r) => r.state === 'bad' || r.state === 'sin').length} atrasadas de ${rows.length}</summary>${tableHtml}</details>` : `<section class="section"><div class="section-head"><h2>Estado de cada cuenta</h2></div>${tableHtml}</section>`) : ''}`;
  },
  after(el, ctx) {
    el.querySelector('.tut-fold')?.addEventListener('toggle', (e) => { ctx.local.tOpen = e.target.open; });
    el.querySelectorAll('[data-tp]').forEach((b) => b.addEventListener('click', () => { ctx.local.tPath = b.dataset.tp; ctx.rerender(); }));
    el.addEventListener('change', (e) => { const id = e.target.dataset.tstep; if (!id) return; const d = loadDone(); d[id] = e.target.checked; saveDone(d); ctx.rerender(); });
    el.querySelector('#tReset')?.addEventListener('click', () => { const d = loadDone(); const groups = ctx.local.tPath === 'auto' ? AUTO : MANUAL; groups.flatMap((g) => g[1]).forEach(([id]) => delete d[id]); saveDone(d); ctx.rerender(); });
    el.querySelector('#tBatch')?.addEventListener('click', async () => { const m = await import('./import.js'); m.openBatch(); location.hash = 'importacion'; });
  },
};
