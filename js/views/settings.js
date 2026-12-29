// Configuración: estructura institucional, creadores, cuentas, datos e integraciones
import { section, esc, ICONS, toast, table, note, confirmBox, modal, platBadge, sourceBadge, fmtDate, isNum, tabs } from '../ui/components.js';
import { store, uid } from '../core/store.js';
import { buildDemo } from '../core/demo.js';
import { UNIT_TYPES, PLATFORMS, creatorUnitAt } from '../core/analytics.js';
import { CONFIG } from '../config.js';
import { FACULTIES } from '../core/directory.js';
import { addDays, ymd } from '../core/metrics.js';
import { unitName, creatorName, bindTabs } from './shared.js';
import { bindPublishCard, publishCard } from './publish.js';

export const settings = {
  render(ctx) {
    ctx.local.setTab ??= 'unidades';
    const s = ctx.state, admin = store.isAdmin();
    const t = ctx.local.setTab;
    const lock = admin ? '' : '<div class="banner binfo">Su rol es Analista: puede consultar e importar, pero solo un administrador modifica la estructura o elimina datos.</div>';
    let body = '';
    if (t === 'unidades') body = `${lock}<div class="card"><div class="row between"><h3>Unidades académicas y administrativas</h3>${admin ? '<div class="row"><button class="btn sm" id="seedFac">Crear UTE oficial y las 8 facultades</button><button class="btn primary sm" id="addUnit">Agregar unidad</button></div>' : ''}</div>
      ${table([{ key: 'n', label: 'Nombre', html: (u) => `<b>${esc(u.name)}</b> ${sourceBadge(u.source)}` }, { key: 't', label: 'Tipo', get: (u) => UNIT_TYPES[u.type] }, { key: 'c', label: 'Creadores vigentes', get: (u) => s.creator_assignments.filter((a) => a.unit_id === u.id && !a.end_date).length, kind: 'int' }, { key: 'a', label: 'Cuentas', get: (u) => s.accounts.filter((a) => a.unit_id === u.id).length, kind: 'int' }, { key: 'x', label: 'Estado', html: (u) => (admin ? `<button class="btn sm" data-edit-unit="${esc(u.id)}">Editar</button> <button class="btn sm" data-toggle-unit="${esc(u.id)}">${u.active === false ? 'Activar' : 'Desactivar'}</button>` : u.active === false ? 'Inactiva' : 'Activa') }], s.units)}
      ${note('Desactivar una unidad la oculta de filtros y comparaciones, pero conserva todo su histórico.')}</div>`;
    if (t === 'creadores') body = `${lock}<div class="card"><div class="row between"><h3>Creadores</h3>${admin ? '<button class="btn primary sm" id="addCreator">Agregar creador</button>' : ''}</div>
      ${table([{ key: 'n', label: 'Nombre', html: (c) => `<b>${esc(c.name)}</b> ${sourceBadge(c.source)}` }, { key: 'p', label: 'Publicaciones asignadas', get: (c) => s.posts.filter((x) => x.creator_id === c.id).length, kind: 'int' }, { key: 'u', label: 'Unidad vigente', get: (c) => unitName(s, creatorUnitAt(s, c.id, ymd(new Date()))) }, { key: 'h', label: 'Historial', html: (c) => s.creator_assignments.filter((a) => a.creator_id === c.id).map((a) => `<div class="small">${esc(unitName(s, a.unit_id))}: ${fmtDate(a.start_date)} → ${a.end_date ? fmtDate(a.end_date) : 'vigente'}</div>`).join('') }, { key: 'x', label: '', html: (c) => (admin ? `<button class="btn sm" data-reassign="${esc(c.id)}">Reasignar unidad</button>` : '') }], s.creators)}
      ${note('Reasignar cierra la asignación vigente y abre una nueva desde la fecha indicada. Las publicaciones anteriores conservan su unidad original.')}</div>`;
    if (t === 'cuentas') body = `${lock}<div class="card"><div class="row between"><h3>Cuentas sociales</h3>${admin ? '<button class="btn primary sm" id="addAcc">Agregar cuenta</button>' : ''}</div>${table([{ key: 'h', label: 'Cuenta', html: (a) => `${platBadge(a.platform)} <b>${esc(a.handle)}</b> ${sourceBadge(a.source)}` }, { key: 'u', label: 'Unidad dueña', get: (a) => unitName(s, a.unit_id) }, { key: 'api', label: 'API', get: (a) => (a.api_enabled ? 'Sincroniza por API' : 'Solo importación') }, { key: 'x', label: '', html: (a) => (admin ? `<button class="btn sm" data-edit-acc="${esc(a.id)}">Editar</button>` : '') }], s.accounts)}
      ${note('Solo cuentas oficiales: UTE y facultades. Los creadores no tienen cuentas aquí: se asignan a cada publicación.')}</div>`;
    if (t === 'datos') {
      const bySource = (c) => Object.entries(s[c].reduce((m, r) => ((m[r.source || '—'] = (m[r.source || '—'] || 0) + 1), m), {})).map(([k, v]) => `${sourceBadge(k) || esc(k)} ${v}`).join(' ');
      body = `<div class="card"><h3>Origen de los datos</h3>${table([{ key: 'c', label: 'Tipo de dato', get: (r) => r.l }, { key: 'n', label: 'Filas', get: (r) => s[r.c].length, kind: 'int' }, { key: 's', label: 'Por fuente', html: (r) => bySource(r.c) }], [['posts', 'Publicaciones'], ['post_metrics', 'Capturas de métricas'], ['account_snapshots', 'Registros de seguidores'], ['audiences', 'Audiencias'], ['campaigns', 'Campañas'], ['creators', 'Creadores'], ['accounts', 'Cuentas']].map(([c, l]) => ({ c, l })))}</div>
        <div class="card" style="margin-top:14px"><h3>Datos DEMO</h3><p class="small muted">Los datos DEMO son ficticios y están marcados en toda la plataforma. Elimínelos antes de presentar resultados reales.</p>
        <div class="row">${store.hasDemo() ? `<button class="btn danger" id="delDemo" ${admin ? '' : 'disabled'}>Eliminar todos los datos DEMO</button>` : (store.mode === 'supabase' ? '<span class="small muted">Datos reales: los datos DEMO están desactivados en la versión publicada.</span>' : '<button class="btn" id="addDemo">Cargar datos DEMO</button>')}</div></div>
        <div class="card" style="margin-top:14px"><h3>Almacenamiento</h3><p class="small">${store.mode === 'supabase' ? `Conectado a Supabase (${esc(CONFIG.supabaseUrl)}). Los datos son compartidos por todo el equipo y protegidos por roles.` : `<b>Modo local.</b> Los datos se guardan solo en este navegador${store.persistent ? '' : ' y, como este navegador no permite almacenamiento, se perderán al cerrar'}. Para trabajar en equipo con datos centralizados, configure Supabase (ver docs/INSTALACION.md).`}</p>
        ${store.mode === 'local' ? `<div class="grid g2" style="margin-top:10px"><div class="field"><label for="lun">Nombre de usuario (modo local)</label><input class="input" id="lun" value="${esc(store.user.name)}"></div><div class="field"><label for="lur">Rol</label><select class="input" id="lur"><option value="admin" ${store.user.role === 'admin' ? 'selected' : ''}>Administrador</option><option value="analista" ${store.user.role === 'analista' ? 'selected' : ''}>Analista</option></select><span class="hint">En modo local el rol solo simula permisos. La seguridad real la da Supabase.</span></div></div><button class="btn sm" id="saveLu">Guardar</button>` : ''}</div>
        <div class="card" style="margin-top:14px"><h3>Umbrales de las conclusiones automáticas</h3><p class="small">Mínimo por grupo: <b>${CONFIG.insights.minGroupN}</b> publicaciones · mínimo del periodo: <b>${CONFIG.insights.minTotalN}</b> · diferencia mínima: <b>${CONFIG.insights.minLiftPct} %</b>. Se ajustan en js/config.js.</p></div>`;
    }
    if (t === 'usuarios') body = `<div class="card"><h3>Usuarios</h3><p class="small muted">El interruptor permite automatizar: lo que enciendan sale al público sin otra revisión. Cada creador, solo en sus cuentas.</p><div id="usrL" class="small muted">Cargando…</div></div>`;
    if (t === 'integraciones') {
      const runs = [...s.sync_runs].sort((a, b) => (a.started_at < b.started_at ? 1 : -1)).slice(0, 10);
      body = `<div class="banner binfo">${ICONS.plug}<div><b>Estado real de las integraciones.</b> Los conectores de Meta Graph API y TikTok API for Business están programados como funciones de servidor (Supabase Edge Functions). Funcionan solo cuando: 1) Supabase está configurado, 2) las funciones están desplegadas y 3) los tokens están guardados como secretos del servidor. Nunca se guardan tokens en este navegador.</div></div>
        <div class="grid g2">${[['meta-sync', 'Meta (Instagram y Facebook)', 'Seguidores diarios, métricas por publicación, demografía de seguidores e interacción.'], ['tiktok-sync', 'TikTok API for Business', 'Seguidores, métricas por video (alcance, reproducciones, tiempo de visualización, finalización) y audiencia por país y género.']].map(([fn, name, what]) => {
          const last = runs.find((r) => r.provider === fn);
          return `<div class="card"><h3>${name}</h3><p class="small muted">${what}</p><p class="small">Estado: <b>${store.mode !== 'supabase' ? 'No disponible en modo local' : last ? `Última sincronización ${fmtDate(last.started_at.slice(0, 10))} · ${esc(last.status)}` : 'Sin sincronizaciones registradas'}</b></p>
            <button class="btn sm" data-sync="${fn}" ${store.mode === 'supabase' && admin ? '' : 'disabled'}>Sincronizar ahora</button></div>`;
        }).join('')}</div>
        ${publishCard()}
        ${runs.length ? `<div class="card" style="margin-top:14px"><h3>Últimas ejecuciones</h3>${table([{ key: 'p', label: 'Conector', get: (r) => r.provider }, { key: 's', label: 'Inicio', get: (r) => r.started_at?.replace('T', ' ').slice(0, 16) }, { key: 'e', label: 'Estado', get: (r) => r.status }, { key: 'd', label: 'Detalle', get: (r) => JSON.stringify(r.detail || {}).slice(0, 140) }], runs)}</div>` : ''}
        ${note('La guía paso a paso para crear las apps de desarrollador, pedir permisos y cargar los tokens está en docs/INTEGRACIONES.md.')}`;
    }
    return `<div class="page-head"><div><h1>Configuración</h1><p>Estructura institucional editable, creadores, cuentas, origen de los datos e integraciones.</p></div></div>
      <div style="margin-bottom:16px">${tabs('set', [['unidades', 'Unidades'], ['creadores', 'Creadores'], ['cuentas', 'Cuentas'], ['datos', 'Datos y almacenamiento'], ['integraciones', 'Integraciones API'], ...(admin && store.mode === 'supabase' ? [['usuarios', 'Usuarios']] : [])], t)}</div>${body}`;
  },
  after(el, ctx) {
    bindTabs(el, 'set', (t) => { ctx.local.setTab = t; ctx.rerender(); });
    const ul = el.querySelector('#usrL'); if (ul) (async () => {
      const { data, error } = await store.supabase.from('profiles').select('*').order('full_name'); if (error || !ul.isConnected) { if (error) ul.textContent = error.message; return; }
      if (data.some((u) => !('can_publish' in u))) { ul.textContent = 'Falta ejecutar supabase/creators-publish.sql.'; return; }
      ul.innerHTML = data.map((u) => { const adm = u.role === 'admin'; const accs = ctx.state.accounts.filter((a) => (ctx.state.creator_accounts || []).some((x) => x.creator_id === u.creator_id && x.account_id === a.id)).map((a) => a.handle);
        return `<label class="sw usr"><input type="checkbox" role="switch" data-usr="${esc(u.id)}" ${adm || u.can_publish ? 'checked' : ''} ${adm ? 'disabled' : ''}><i></i><span><b>${esc(u.full_name || 'Sin nombre')}</b><small>${adm ? 'Administrador' : u.role === 'creador' ? `Creador · ${accs.length ? esc(accs.join(', ')) : '<span class="pb-no">sin cuentas asignadas</span>'}` : 'Analista · todas las cuentas'}</small></span></label>${adm ? '' : `<button class="btn sm" type="button" style="margin:0 0 12px 72px" data-pw="${esc(u.id)}">Cambiar clave</button>`}`; }).join('');
      ul.querySelectorAll('[data-pw]').forEach((b) => b.addEventListener('click', () => passwordForm(data.find((u) => u.id === b.dataset.pw))));
      ul.querySelectorAll('[data-usr]').forEach((c) => c.addEventListener('change', async () => {
        c.disabled = true; const { data: ok, error: e } = await store.supabase.from('profiles').update({ can_publish: c.checked }).eq('id', c.dataset.usr).select('id');
        if (e || !ok?.length) { c.checked = !c.checked; toast(e?.message || 'No se pudo guardar.', 'err'); } else toast(c.checked ? 'Ya puede automatizar' : 'Ya no puede automatizar', 'ok'); c.disabled = false; }));
    })();
    const s = ctx.state;
    const safe = (fn) => async (...a) => { try { await fn(...a); ctx.rerender(); } catch (e) { toast(e.message, 'err'); } };
    el.querySelector('#addUnit')?.addEventListener('click', () => unitForm(null, ctx));
    el.querySelector('#seedFac')?.addEventListener('click', safe(async () => {
      const N = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\(demo\)|facultad de|fac\.|"/g, '').replace(/\s+/g, ' ').trim();
      const have = new Set(s.units.map((u) => N(u.name)));
      const add = FACULTIES.filter((f) => !have.has(N(f.name))).map((f) => ({ id: uid('u'), name: f.name.replace(/"/g, ''), type: 'facultad', parent_id: null, active: true, source: 'manual' }));
      if (!s.units.some((u) => u.type === 'educacion_continua')) add.push({ id: uid('u'), name: 'Educación Continua', type: 'educacion_continua', parent_id: null, active: true, source: 'manual' });
      if (!s.units.some((u) => u.type === 'institucional')) add.unshift({ id: uid('u'), name: 'UTE oficial', type: 'institucional', parent_id: null, active: true, source: 'manual' });
      if (!add.length) { toast('Las 8 facultades ya existen.', 'ok'); return; }
      await store.insert('units', add); toast(`${add.length} facultades creadas. Al importar, asigne cada cuenta (Instagram, Facebook, TikTok) a su facultad.`, 'ok');
    }));
    el.querySelectorAll('[data-edit-unit]').forEach((b) => b.addEventListener('click', () => unitForm(s.units.find((u) => u.id === b.dataset.editUnit), ctx)));
    el.querySelectorAll('[data-toggle-unit]').forEach((b) => b.addEventListener('click', safe(async () => { const u = s.units.find((x) => x.id === b.dataset.toggleUnit); await store.update('units', u.id, { active: u.active === false }); toast('Unidad actualizada.', 'ok'); })));
    el.querySelector('#addCreator')?.addEventListener('click', () => creatorForm(ctx));
    el.querySelector('#addAcc')?.addEventListener('click', () => newAccountForm(ctx));
    el.querySelectorAll('[data-reassign]').forEach((b) => b.addEventListener('click', () => reassignForm(b.dataset.reassign, ctx)));
    el.querySelectorAll('[data-edit-acc]').forEach((b) => b.addEventListener('click', () => accountForm(s.accounts.find((a) => a.id === b.dataset.editAcc), ctx)));
    el.querySelector('#delDemo')?.addEventListener('click', safe(async () => { if (await confirmBox('Eliminar datos DEMO', 'Se eliminarán todas las filas marcadas como DEMO. Los datos importados o de API no se tocan.', 'Eliminar DEMO', true)) { await store.clearDemo(); toast('Datos DEMO eliminados.', 'ok'); } }));
    el.querySelector('#addDemo')?.addEventListener('click', safe(async () => { const d = buildDemo(); for (const [c, rows] of Object.entries(d)) if (rows.length) await store.insert(c, rows); toast('Datos DEMO cargados.', 'ok'); }));
    el.querySelector('#saveLu')?.addEventListener('click', safe(async () => { await store.setLocalUser({ name: el.querySelector('#lun').value.trim() || 'Usuario local', role: el.querySelector('#lur').value }); toast('Usuario actualizado.', 'ok'); }));
    bindPublishCard(el, ctx);
    el.querySelectorAll('[data-sync]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = 'Sincronizando…';
      try { const { data, error } = await store.supabase.functions.invoke(b.dataset.sync, { body: { mode: 'manual' } }); if (error) throw error; toast(`Sincronización terminada: ${JSON.stringify(data).slice(0, 120)}`, 'ok'); await store.load(); ctx.rerender(); }
      catch (e) { toast(`La sincronización falló: ${e.message}. Revise los secretos y permisos (docs/INTEGRACIONES.md).`, 'err'); b.disabled = false; b.textContent = 'Sincronizar ahora'; }
    }));
  },
};

function unitForm(u, ctx) {
  const m = modal(`<div class="modal-head"><h2>${u ? 'Editar unidad' : 'Nueva unidad'}</h2><button class="btn ghost" data-close>${ICONS.x}</button></div>
    <form class="form" id="uf"><div class="field"><label for="un">Nombre</label><input class="input" id="un" required value="${esc(u?.name || '')}"></div>
    <div class="field"><label for="ut">Tipo</label><select class="input" id="ut">${Object.entries(UNIT_TYPES).map(([k, l]) => `<option value="${k}" ${u?.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div></form>`);
  m.el.querySelector('#uf').onsubmit = async (e) => {
    e.preventDefault(); const name = m.el.querySelector('#un').value.trim(), type = m.el.querySelector('#ut').value;
    try { if (u) await store.update('units', u.id, { name, type }); else await store.insert('units', [{ id: uid('u'), name, type, parent_id: null, active: true, source: 'manual' }]); m.close(); toast('Unidad guardada.', 'ok'); ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
  };
}
/** Clave temporal puesta por un administrador (función user-admin). La persona crea la suya al entrar. */
function passwordForm(u) {
  const m = modal(`<div class="modal-head"><h2>Cambiar clave</h2><button class="btn ghost" data-close>${ICONS.x}</button></div>
    <form class="form" id="pwf"><p class="small muted">${esc(u.full_name || 'Usuario')}: la clave anterior deja de servir. Al entrar con esta, ARTI le pedirá crear una propia. No se envía ningún correo.</p>
    <div class="field"><label for="pw1">Clave temporal (mínimo 8 caracteres)</label><input class="input" id="pw1" type="password" autocomplete="new-password" minlength="8" required></div>
    <div class="field"><label for="pw2">Repita la clave</label><input class="input" id="pw2" type="password" autocomplete="new-password" minlength="8" required></div>
    <label class="check"><input type="checkbox" id="pws"> Mostrar clave</label>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary" type="submit">Guardar clave</button></div></form>`);
  const q = (x) => m.el.querySelector(x);
  q('#pws').onchange = (e) => { q('#pw1').type = q('#pw2').type = e.target.checked ? 'text' : 'password'; };
  q('#pwf').onsubmit = async (e) => {
    e.preventDefault(); if (q('#pw1').value !== q('#pw2').value) return toast('Las claves no coinciden.', 'err');
    const b = q('#pwf [type=submit]'); b.disabled = true;
    try {
      const { data, error } = await store.supabase.functions.invoke('user-admin', { body: { user_id: u.id, password: q('#pw1').value } });
      const msg = error ? (await error.context?.json?.().catch(() => null))?.error || error.message : data?.error;
      if (msg) throw new Error(msg);
      m.close(); toast('Clave cambiada. Entréguesela por un canal privado.', 'ok');
    } catch (err) { toast(err.message, 'err'); b.disabled = false; }
  };
}
function creatorForm(ctx) {
  const s = ctx.state;
  const m = modal(`<div class="modal-head"><h2>Nuevo creador</h2><button class="btn ghost" data-close>${ICONS.x}</button></div>
    <form class="form" id="crf"><div class="field"><label for="cn">Nombre completo</label><input class="input" id="cn" required></div>
    <div class="field"><label for="cph">Foto (URL, opcional)</label><input class="input" id="cph" type="url"></div>
    <div class="grid g2"><div class="field"><label for="cu">Unidad</label><select class="input" id="cu">${s.units.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select></div><div class="field"><label for="cd">Desde</label><input class="input" type="date" id="cd" value="${ymd(new Date())}"></div></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div></form>`, { wide: true });
  m.el.querySelector('#crf').onsubmit = async (e) => {
    e.preventDefault(); const v = (id) => m.el.querySelector(id).value.trim();
    const id = uid('cr');
    try {
      await store.insert('creators', [{ id, name: v('#cn'), photo_url: v('#cph') || null, handles: {}, links: {}, active: true, source: 'manual' }]);
      await store.insert('creator_assignments', [{ id: uid('as'), creator_id: id, unit_id: v('#cu'), start_date: v('#cd'), end_date: null, source: 'manual' }]);
      m.close(); toast('Creador registrado.', 'ok'); ctx.rerender();
    } catch (err) { toast(err.message, 'err'); }
  };
}
function reassignForm(cid, ctx) {
  const s = ctx.state; const c = s.creators.find((x) => x.id === cid);
  const m = modal(`<div class="modal-head"><h2>Reasignar a ${esc(c.name)}</h2><button class="btn ghost" data-close>${ICONS.x}</button></div>
    <form class="form" id="rf"><div class="field"><label for="ru">Nueva unidad</label><select class="input" id="ru">${s.units.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="rd">A partir de</label><input class="input" type="date" id="rd" value="${ymd(new Date())}" required><span class="hint">Las publicaciones anteriores a esta fecha conservan su unidad actual.</span></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Reasignar</button></div></form>`);
  m.el.querySelector('#rf').onsubmit = async (e) => {
    e.preventDefault(); const unit = m.el.querySelector('#ru').value, date = m.el.querySelector('#rd').value;
    try {
      for (const a of s.creator_assignments.filter((x) => x.creator_id === cid && !x.end_date)) await store.update('creator_assignments', a.id, { end_date: addDays(date, -1) });
      await store.insert('creator_assignments', [{ id: uid('as'), creator_id: cid, unit_id: unit, start_date: date, end_date: null, source: 'manual' }]);
      m.close(); toast('Creador reasignado; el histórico se conserva.', 'ok'); ctx.rerender();
    } catch (err) { toast(err.message, 'err'); }
  };
}
/** Alta manual de una cuenta oficial (p. ej. TikTok sin API todavía) para poder planificar en ella. */
function newAccountForm(ctx) {
  const s = ctx.state;
  const m = modal(`<div class="modal-head"><h2>Agregar cuenta</h2><button class="btn ghost" data-close>${ICONS.x}</button></div>
    <form class="form" id="naf"><div class="grid g2"><div class="field"><label for="nap">Red</label><select class="input" id="nap">${Object.entries(PLATFORMS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="field"><label for="nah">Nombre de la cuenta</label><input class="input" id="nah" required maxlength="80" placeholder="Ej.: ute_oficial"></div></div>
    <div class="field"><label for="nau">Unidad dueña de la cuenta</label><select class="input" id="nau"><option value="">—</option>${s.units.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select><span class="hint">Sirve para planificar en esa cuenta. No conecta la API ni pide claves.</span></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div></form>`);
  m.el.querySelector('#naf').onsubmit = async (e) => {
    e.preventDefault(); const v = (q) => m.el.querySelector(q).value.trim(); const platform = v('#nap'), handle = v('#nah').replace(/^@/, '');
    if (!handle) return toast('Escriba el nombre de la cuenta.', 'err');
    if (s.accounts.some((a) => a.platform === platform && a.handle.replace(/^@/, '').toLowerCase() === handle.toLowerCase())) return toast('Esa cuenta ya existe.', 'err');
    try { await store.insert('accounts', [{ id: uid('acc'), platform, handle, owner_type: 'institucional', unit_id: v('#nau') || null, creator_id: null, external_id: null, api_enabled: false, source: 'manual' }]); m.close(); toast('Cuenta agregada.', 'ok'); ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
  };
}
function accountForm(a, ctx) {
  const s = ctx.state;
  const m = modal(`<div class="modal-head"><h2>${platBadge(a.platform)} ${esc(a.handle)}</h2><button class="btn ghost" data-close>${ICONS.x}</button></div>
    <form class="form" id="af"><div class="field"><label for="au">Unidad dueña de la cuenta</label><select class="input" id="au"><option value="">—</option>${s.units.map((u) => `<option value="${esc(u.id)}" ${a.unit_id === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>
    <div class="grid g2"><div class="field"><label for="ax">ID externo (para API)</label><input class="input" id="ax" value="${esc(a.external_id || '')}" placeholder="${a.platform === 'tiktok' ? 'open_id de TikTok' : a.platform === 'instagram' ? 'ID de la cuenta profesional de Instagram' : 'ID de la Página'}"></div>
    <div class="field"><label>Sincronización</label><label class="check"><input type="checkbox" id="aapi" ${a.api_enabled ? 'checked' : ''}> Sincronizar por API</label><span class="hint">Solo funciona con Supabase y los conectores configurados.</span></div></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Cancelar</button><button class="btn primary">Guardar</button></div></form>`);
  m.el.querySelector('#af').onsubmit = async (e) => {
    e.preventDefault();
    const patch = { owner_type: 'institucional', unit_id: m.el.querySelector('#au').value || null, creator_id: null, external_id: m.el.querySelector('#ax').value.trim() || null, api_enabled: m.el.querySelector('#aapi').checked };
    if (patch.api_enabled && !patch.external_id) return toast('Para sincronizar por API indique el ID externo de la cuenta.', 'err');
    try { await store.update('accounts', a.id, patch); m.close(); toast('Cuenta actualizada.', 'ok'); ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
  };
}
