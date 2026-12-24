// Publicación automática: archivos de la pieza, autorización del administrador y cola de publicaciones.
import { esc, modal, toast, confirmBox } from '../ui/components.js';
import { PLATFORMS, FORMATS } from '../core/analytics.js';
import { store } from '../core/store.js';
import { siblings } from '../core/plan-order.js';
import { JOB, NEEDS, changesSince, checkPiece, isAuto, jobOf, liveJob, needList, planInstant, planKey, staleJob } from '../core/publish.js';
import { bindTiktok, readyHtml, bindReady, tiktokLine, tiktokNotice } from './platforms.js';

const BUCKET = 'plan-media';
/** Solo existe con Supabase y después de ejecutar supabase/auto-publish.sql. */
export const canPublish = () => store.mode === 'supabase' && (store.state.publish_settings || []).length > 0 && store.planHas('media');
export const isOn = () => !!store.state.publish_settings?.[0]?.enabled;
export const ecTime = (iso) => (iso ? new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '');
export const accOf = (id) => store.state.accounts.find((a) => a.id === id);
export const accName = (id) => { const a = accOf(id); return a ? `${PLATFORMS[a.platform]} · ${a.handle}` : ''; };
const chip = (j) => `<span class="pl-st" style="--sc:${JOB[j.status][1]}">${JOB[j.status][0]}</span>`;
const safeUrl = (u) => (/^https:\/\//.test(u || '') ? u : '');

async function reload() {
  for (const c of ['publish_jobs', 'publish_settings']) { const { data, error } = await store.supabase.from(c).select('*').limit(1000).order(c === 'publish_jobs' ? 'approved_at' : 'id', { ascending: false }); if (!error) store.state[c] = data; }
}
async function rpc(fn, args) { const { error } = await store.supabase.rpc(fn, args); await reload(); if (error) throw new Error(error.message); }

/** Imagen → JPEG (lo único que acepta Instagram), con 1440 px de ancho como máximo. */
async function toJpeg(file) {
  const bmp = await createImageBitmap(file); const k = Math.min(1, 1440 / bmp.width); const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return { blob: await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92)), w: c.width, h: c.height };
}
const videoInfo = (file) => new Promise((ok) => { const v = document.createElement('video'); const u = URL.createObjectURL(file); const end = (x) => { URL.revokeObjectURL(u); ok(x); }; v.preload = 'metadata'; v.onloadedmetadata = () => end({ w: v.videoWidth, h: v.videoHeight, dur: Math.round(v.duration * 10) / 10 }); v.onerror = () => end({}); v.src = u; });
async function upload(file) {
  const video = file.type.startsWith('video/');
  if (video && !['video/mp4', 'video/quicktime'].includes(file.type)) throw new Error('el video debe ser MP4 o MOV.');
  if (!video && !file.type.startsWith('image/')) throw new Error('solo se admiten imágenes y videos.');
  let img = null; if (!video) try { img = await toJpeg(file); } catch { throw new Error('no se pudo leer la imagen. Use JPG o PNG.'); }
  const type = video ? file.type : 'image/jpeg'; const blob = video ? file : img.blob;
  const path = `${crypto.randomUUID()}.${!video ? 'jpg' : type === 'video/mp4' ? 'mp4' : 'mov'}`;
  const { error } = await store.supabase.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
  if (error) throw new Error(/exceeded|too large|size/i.test(error.message) ? `pesa ${Math.round(blob.size / 1048576)} MB y supera el límite de Supabase (50 MB en el plan gratuito). Expórtelo más liviano.` : error.message);
  return { path, type, name: file.name.slice(0, 120), size: blob.size, ...(video ? await videoInfo(file) : { w: img.w, h: img.h }) };
}
export async function links(media, download = false) {
  if (!media.length) return {};
  const { data } = await store.supabase.storage.from(BUCKET).createSignedUrls(media.map((m) => m.path), 3600, download ? { download: true } : undefined);
  return Object.fromEntries((data || []).filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl]));
}
export const mediaHtml = (media, url, edit) => media.map((m, i) => `<figure class="pb-m">${!url[m.path] ? '<div class="pb-x small muted">Archivo no disponible</div>' : m.type.startsWith('video/') ? `<video src="${esc(url[m.path])}" controls preload="metadata"></video>` : `<img src="${esc(url[m.path])}" alt="${esc(m.name)}">`}
  <figcaption class="small"><span title="${esc(m.name)}">${media.length > 1 ? `${i + 1}. ` : ''}${esc(m.name)}</span>${edit ? `${i ? `<button type="button" class="btn ghost sm" data-pbup="${i}" aria-label="Mover antes">‹</button>` : ''}<button type="button" class="btn ghost sm" data-pbdel="${i}" aria-label="Quitar archivo">✕</button>` : ''}</figcaption></figure>`).join('');

/** Editor de piezas. o = { r, art, now, saved, isDirty, touch, redraw }: art es el espacio para cargar archivos; now(), la pieza como está en el formulario; saved(), la guardada (o null si es nueva). */
export async function mountPublish(host, o) {
  if (!host || !canPublish()) return;
  const { r, art } = o; r.media = r.media || []; let url = {};
  // Se actualiza mientras se escribe: qué está listo y qué falta.
  const need = () => {
    const ul = host.querySelector('.pb-need'); if (!ul) return; const x = o.now(); const a = accOf(x.account_id); const w = checkPiece({ ...x, status: 'aprobado' }, a).warn;
    const list = needList(x, a); host.firstElementChild.classList.toggle('is-dirty', o.isDirty()); host.querySelector('.pb-h').textContent = list.every((n) => n[1]) ? 'Lista para programar' : '¿Qué falta para publicarla?';
    ul.innerHTML = `${list.map(([t, ok, why]) => `<li class="${ok ? 'ok' : ''}"><i>${ok ? '✓' : '○'}</i><b>${esc(t)}</b>${why ? ` <span>${esc(why)}</span>` : ''}</li>`).join('')}${w.map((t) => `<li class="pb-warn"><i>!</i><span>${esc(t)}</span></li>`).join('')}`;
  };
  const one = () => r.media.length === 1 && o.now().format !== 'carrusel'; // un solo archivo: subir otro lo reemplaza
  const draw = async () => {
    url = await links(r.media); if (!host.isConnected) return; const busy = r._busy || '';
    const saved = o.saved(); const rows = saved ? siblings(store.state.content_plan || [], saved) : [];
    const running = rows.some((x) => ['publicando', 'publicado', 'revisar'].includes(jobOf(store.state.publish_jobs, x.id)?.status));
    const line = (x) => {
      const a = accOf(x.account_id); const j = jobOf(store.state.publish_jobs, x.id); const live = liveJob(store.state.publish_jobs, x); const c = checkPiece(x, a);
      if (!isAuto(x.platform)) return tiktokLine(x);
      if (live) return `<li><b>${esc(accName(x.account_id))}</b> ${chip(live)} <span class="small">${live.status === 'programado' ? `Sale el ${ecTime(live.scheduled_at)}. Autorizó ${esc(live.approved_by_name || 'un administrador')}.` : live.status === 'publicado' ? `${ecTime(live.published_at)} ${safeUrl(live.permalink) ? `<a href="${esc(live.permalink)}" target="_blank" rel="noopener">ver ↗</a>` : ''}` : esc(live.last_error || '')}</span>${store.isAdmin() ? jobActs(live) : ''}</li>`;
      const past = c.stop.filter((t) => t !== 'La fecha y hora ya pasaron.').length === 0;
      return `<li><b>${esc(accName(x.account_id))}</b> ${j && j.status !== 'publicado' ? `${chip(j.status === 'programado' ? { status: 'cancelado' } : j)} <span class="small">${esc(j.status === 'programado' ? 'La pieza cambió después de autorizarla' : j.last_error || '')}</span>` : ''}
        <span class="small pb-saved">${c.stop.length ? `<span class="pb-no">${c.stop.map(esc).join(' ')}</span>` : 'Lista para programar.'}</span><span class="small muted pb-unsaved">Hay cambios sin guardar.</span>
        ${store.isAdmin() && past ? `<span class="row pb-acts">${!c.stop.length ? `<button type="button" class="btn primary sm" data-pbgo="${esc(x.id)}">${staleJob(store.state.publish_jobs, x) ? 'Actualizar publicación' : 'Autorizar y programar'}</button>` : ''}<button type="button" class="btn sm" data-pbnow="${esc(x.id)}">Publicar ahora</button></span>` : ''}</li>`;
    };
    art.innerHTML = `<div class="qa-lab">Arte o video</div>${r.media.length ? `<div class="pb-ms">${mediaHtml(r.media, url, !running)}</div>` : ''}
      ${running ? '' : `<label class="pb-drop ${busy ? 'is-busy' : ''}"><b>${busy || (one() ? 'Cambiar archivo' : r.media.length ? '+ Agregar otro archivo' : 'Suba aquí el arte o el video')}</b><span>Arrastre el archivo o haga clic para elegirlo. ${esc(NEEDS[o.now().format] || '')} Hasta 50 MB por archivo.</span><input type="file" accept="image/*,video/mp4,video/quicktime" multiple hidden ${busy ? 'disabled' : ''}></label>`}`;
    host.innerHTML = `<div class="pb"><div class="small pb-h" style="font-weight:700"></div><ul class="pb-need"></ul>
      ${rows.length ? `<div class="small" style="font-weight:700;margin-top:10px">Estado en cada cuenta</div>${isOn() ? '' : '<p class="small pb-warn">Está apagada. Un administrador la enciende en Configuración › Integraciones API.</p>'}
        <ul class="pb-l">${rows.map(line).join('')}</ul>${store.isAdmin() ? '' : '<p class="small muted">Solo el administrador autoriza lo que se publica. Si cambia una pieza ya autorizada, tendrá que autorizarla otra vez.</p>'}` : ''}</div>`;
    need();
    const drop = art.querySelector('.pb-drop'); const add = async (files) => {
      if (!files.length || r._busy) return; o.touch(); const swap = files.length === 1 && one();
      for (const [i, f] of files.entries()) { r._busy = `Subiendo ${i + 1} de ${files.length}…`; await draw(); try { const up = await upload(f); r.media = swap ? [up] : [...r.media, up]; } catch (err) { toast(`${f.name}: ${err.message}`, 'err'); } }
      r._busy = ''; if (host.isConnected) await draw(); else o.redraw();
    };
    drop?.querySelector('input').addEventListener('change', (e) => { e.stopPropagation(); add([...e.target.files]); });
    drop?.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); }); drop?.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop?.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); add([...e.dataTransfer.files]); });
    art.querySelectorAll('[data-pbdel]').forEach((b) => b.addEventListener('click', () => { r.media = r.media.filter((_, i) => i !== +b.dataset.pbdel); o.touch(); draw(); }));
    art.querySelectorAll('[data-pbup]').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.pbup; const m = [...r.media]; [m[i - 1], m[i]] = [m[i], m[i - 1]]; r.media = m; o.touch(); draw(); }));
    bindTiktok(host, () => draw(), () => !r._busy && !o.isDirty());
    host.querySelectorAll('[data-pbgo],[data-pbnow]').forEach((b) => b.addEventListener('click', () => authorize(rows.find((x) => x.id === (b.dataset.pbgo || b.dataset.pbnow)), !!b.dataset.pbnow)));
    bindJobActs(host, draw);
  };
  const authorize = async (x, now) => {
    if (r._busy) return toast('Espere a que termine de subir el archivo.');
    if (o.isDirty()) return toast('Guarde primero los cambios de la pieza y vuelva a abrirla.');
    await askAuthorize([x], now); draw();
  };
  for (const ev of ['input', 'change']) o.form.addEventListener(ev, () => setTimeout(need)); // después de que el editor anote que hay cambios
  await draw(); await reload(); if (host.isConnected && !r._busy) draw();
}

/** Muestra lo que va a salir (y qué cambió, si ya estaba programado) y pide la autorización. rows: la misma pieza en una o varias cuentas. */
export async function askAuthorize(rows, now = false) {
  if (!isOn()) { toast('La publicación automática está apagada. Enciéndala en Configuración › Integraciones API.', 'err'); return; }
  const x = rows[0]; const w = [...new Set(rows.flatMap((r) => checkPiece(r, accOf(r.account_id)).warn))]; const url = await links(x.media || []);
  const old = !now && staleJob(store.state.publish_jobs, x); const diff = old ? changesSince(old, x, accName, (f) => FORMATS[f] || f) : [];
  const names = rows.map((r) => esc(accName(r.account_id))).join('</b> y <b>');
  const ok = await confirmBox(now ? 'Publicar ahora' : old ? '¿Actualizar la publicación programada?' : 'Autorizar y programar', `${old ? `<b>${esc(x.title)}</b> ya estaba programada y ${diff.length ? 'cambió' : 'se modificó'}. Mientras no la actualice, no saldrá.</p>${diff.length ? `<table class="tbl pb-diff"><thead><tr><th></th><th>Antes</th><th>Ahora</th></tr></thead><tbody>${diff.map((d) => `<tr>${d.map((t, i) => (i ? `<td>${esc(t)}</td>` : `<th>${esc(t)}</th>`)).join('')}</tr>`).join('')}</tbody></table>` : ''}<p>Saldrá ` : 'Se publicará '}en <b>${names}</b> como ${esc(FORMATS[x.format] || x.format)} ${now ? '<b>en los próximos minutos</b>' : `el <b>${ecTime(planInstant(x))}</b>`}, a la vista de todos.</p>
    <div class="pb-ms">${mediaHtml(x.media || [], url, false)}</div><div class="pb-cap">${x.format === 'historia' ? '<i class="muted">Las historias salen sin texto.</i>' : esc(x.copy || '(sin texto)')}</div>${w.length ? `<p class="small pb-warn">${w.map(esc).join(' ')}</p>` : ''}<p class="small muted">Si alguien cambia el texto, el archivo, la cuenta o la hora, se detiene y ARTI pregunta si quiere actualizarla.`, now ? 'Publicar ahora' : old ? 'Sí, actualizar' : 'Autorizar');
  if (!ok) { if (old) toast('Quedó sin programar. Puede actualizarla en Planificación › Publicación.'); return; }
  const bad = [];
  for (const r of rows) try { await rpc('authorize_publish', { p_plan: r.id, p_caption: r.copy || '', p_media: r.media || [], p_key: planKey(r), p_now: now }); } catch (e) { bad.push(`${accName(r.account_id)}: ${e.message}`); }
  if (bad.length) toast(bad.join(' · '), 'err'); else toast(now ? 'En cola: sale en los próximos minutos' : old ? 'Publicación actualizada' : 'Programada', 'ok');
}

// Vigila los cambios hechos en esta pantalla (editor, arrastre o deshacer) sobre piezas que ya estaban programadas.
let view = null, timer = null; const touched = new Set();
/** Se llama al mostrar Planificación. */
export function watchPublish(ctx) {
  if (!canPublish()) return; const first = !view; view = ctx; if (!first) return;
  store.onChange(() => {
    const plan = new Map((store.state.content_plan || []).map((r) => [r.id, r]));
    for (const j of store.state.publish_jobs || []) if (j.status === 'programado' && plan.has(j.plan_id) && !liveJob(store.state.publish_jobs, plan.get(j.plan_id))) touched.add(j.plan_id);
    if (touched.size) { clearTimeout(timer); timer = setTimeout(offerUpdate, 1500); }
  });
}
async function offerUpdate(again = true) {
  if (document.querySelector('.overlay')) { timer = setTimeout(offerUpdate, 1500); return; } // no se encima a otra ventana abierta
  const ids = [...touched]; await reload();
  const rows = (store.state.content_plan || []).filter((r) => ids.includes(r.id)); const jobs = store.state.publish_jobs;
  if (again === true && rows.some((r) => jobOf(jobs, r.id)?.status === 'programado')) { timer = setTimeout(() => offerUpdate(false), 2500); return; } // el cambio todavía se está guardando
  touched.clear();
  const st = rows.filter((r) => staleJob(jobs, r)); if (!st.length) return;
  if (!store.isAdmin()) { toast('Esta pieza estaba programada y se detuvo por el cambio. El administrador verá el aviso para actualizarla.'); view.rerender(); return; }
  const groups = new Map(); for (const r of st) { const k = `${r.multi_id || r.id}|${r.format}`; groups.set(k, [...(groups.get(k) || []), r]); }
  for (const g of groups.values()) {
    const stop = [...new Set(g.flatMap((r) => checkPiece(r, accOf(r.account_id)).stop))];
    if (stop.length) toast(`"${g[0].title}" estaba programada y se detuvo. ${stop.join(' ')}`, 'err'); else await askAuthorize(g);
  }
  view.rerender();
}
/** Aviso arriba de Planificación: piezas programadas que alguien cambió y esperan al administrador. */
export function updateNotice() {
  if (!canPublish()) return '';
  const xs = (store.state.content_plan || []).filter((r) => r.status !== 'publicado' && staleJob(store.state.publish_jobs, r)); if (!xs.length) return tiktokNotice();
  return `${tiktokNotice()}<div class="pl-note warn"><div><b>${xs.length === 1 ? '1 publicación programada cambió' : `${xs.length} publicaciones programadas cambiaron`} y no ${xs.length === 1 ? 'saldrá' : 'saldrán'} hasta actualizarse.</b> ${store.isAdmin() ? '<button class="btn sm" data-pltab="pub">Revisar</button>' : 'El administrador debe confirmarlo.'}</div></div>`;
}

const jobActs = (j) => (j.status === 'programado' ? `<span class="row pb-acts"><button type="button" class="btn sm" data-pbcancel="${esc(j.id)}">Cancelar</button></span>`
  : j.status === 'revisar' ? `<span class="row pb-acts"><button type="button" class="btn sm" data-pbyes="${esc(j.id)}">Sí salió</button><button type="button" class="btn sm" data-pbno="${esc(j.id)}">No salió</button></span>` : '');
function bindJobActs(el, after) {
  const on = (sel, fn, msg) => el.querySelectorAll(sel).forEach((b) => b.addEventListener('click', async (e) => { e.stopPropagation(); b.disabled = true; try { await fn(b); toast(msg, 'ok'); } catch (err) { toast(err.message, 'err'); } after(); }));
  on('[data-pbcancel]', (b) => rpc('cancel_publish', { p_job: b.dataset.pbcancel }), 'Publicación cancelada');
  on('[data-pbyes]', (b) => rpc('resolve_publish', { p_job: b.dataset.pbyes, p_published: true }), 'Marcada como publicada');
  on('[data-pbno]', (b) => rpc('resolve_publish', { p_job: b.dataset.pbno, p_published: false }), 'Marcada como no publicada. Ya puede autorizarla otra vez.');
}

/** Pestaña "Publicación": lo que necesita atención, lo programado y lo ya publicado. */
export function queueHtml() {
  const jobs = [...(store.state.publish_jobs || [])]; const plan = new Map((store.state.content_plan || []).map((r) => [r.id, r]));
  const last = jobs.filter((j) => !j.plan_id || jobOf(jobs, j.plan_id)?.id === j.id); // solo la última autorización de cada pieza
  const by = (k, dir = 1, f = 'scheduled_at') => last.filter((j) => k.includes(j.status)).sort((a, b) => dir * (Date.parse(a[f]) - Date.parse(b[f])));
  const item = (j) => { const r = plan.get(j.plan_id); return `<li><b>${ecTime(j.status === 'publicado' ? j.published_at : j.scheduled_at)}</b> ${chip(j)} <span>${esc(accName(j.account_id))} · ${esc(FORMATS[j.format] || j.format)} · ${esc(r?.title || j.caption.slice(0, 60) || 'Pieza eliminada')}</span>
    ${safeUrl(j.permalink) ? `<a href="${esc(j.permalink)}" target="_blank" rel="noopener">ver ↗</a>` : ''}${r ? ` <button class="btn ghost sm" data-plan="${esc(r.id)}">Abrir pieza</button>` : ''}${j.last_error ? `<span class="small pb-no">${esc(j.last_error)}</span>` : ''}${store.isAdmin() ? jobActs(j) + (r && staleJob(jobs, r) ? (() => { const no = checkPiece(r, accOf(r.account_id)).stop; return no.length ? `<span class="small pb-no">${no.map(esc).join(' ')}</span>` : `<button class="btn primary sm" data-pbupd="${esc(r.id)}">Actualizar</button>`; })() : '') : ''}</li>`; };
  const box = (t, xs, none) => `<div class="card" style="margin-top:14px"><h3>${t}${xs.length ? ` (${xs.length})` : ''}</h3>${xs.length ? `<ul class="pb-l">${xs.map(item).join('')}</ul>` : `<p class="small muted">${none}</p>`}</div>`;
  return `${isOn() ? '' : '<div class="pl-note warn"><div><b>La publicación automática está apagada.</b> No saldrá nada hasta que un administrador la encienda en Configuración › Integraciones API.</div></div>'}
    ${readyHtml()}${box('Necesitan atención', by(['revisar', 'error', 'cancelado'], -1).slice(0, 30), 'Nada pendiente.')}${box('Programadas', by(['programado', 'publicando']), 'No hay publicaciones programadas. Abra una pieza aprobada, suba el arte y pulse "Autorizar y programar".')}${box('Publicadas', by(['publicado'], -1, 'published_at').slice(0, 30), 'Todavía no se ha publicado nada desde ARTI.')}`;
}
export function bindQueue(el, ctx) {
  bindJobActs(el, () => ctx.rerender()); bindReady(el, ctx); bindTiktok(el, () => ctx.rerender());
  el.querySelectorAll('[data-pbupd]').forEach((b) => b.addEventListener('click', async () => { const r = (store.state.content_plan || []).find((x) => x.id === b.dataset.pbupd); if (r) await askAuthorize([r]); ctx.rerender(); }));
}

/** Tarjeta de Configuración › Integraciones: encender, apagar y revisar permisos sin publicar. */
export function publishCard() {
  if (!canPublish()) return '';
  const st = store.state.publish_settings[0]; const dis = store.isAdmin() ? '' : 'disabled';
  return `<div class="card" style="margin-top:14px"><h3>Publicación automática (Instagram y Facebook)</h3><p class="small muted">Publica a su hora solo las piezas que un administrador autorizó. Apagarla detiene de inmediato todo lo que aún no empezó a salir.</p>
    <p class="small">Estado: <b>${st.enabled ? 'Encendida' : 'Apagada'}</b>${st.updated_by_name ? ` · último cambio: ${esc(st.updated_by_name)}, ${ecTime(st.updated_at)}` : ''}</p>
    <div class="row"><button class="btn sm" id="pbCheck" ${dis}>Revisar conexión</button><button class="btn sm ${st.enabled ? 'danger' : 'primary'}" id="pbToggle" ${dis}>${st.enabled ? 'Apagar' : 'Encender'}</button></div><div id="pbRes" class="small" style="margin-top:8px"></div></div>`;
}
export function bindPublishCard(el, ctx) {
  el.querySelector('#pbToggle')?.addEventListener('click', async () => {
    const on = !isOn();
    if (on && !(await confirmBox('Encender la publicación automática', 'Desde ahora, las piezas que un administrador autorice se publicarán solas en las cuentas reales, a la hora planificada.', 'Encender'))) return;
    try { await rpc('set_publishing', { p_on: on }); toast(on ? 'Encendida' : 'Apagada', 'ok'); } catch (e) { toast(e.message, 'err'); } ctx.rerender();
  });
  el.querySelector('#pbCheck')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, out = el.querySelector('#pbRes'); b.disabled = true; out.textContent = 'Consultando a Meta…';
    try {
      const { data, error } = await store.supabase.functions.invoke('auto-publish', { body: { mode: 'check' } }); if (error) throw error; if (data.error) throw new Error(data.error);
      out.innerHTML = `${data.missing.length ? `<p class="pb-no">Al token le faltan estos permisos: ${data.missing.map(esc).join(', ')}.</p>` : '<p>✓ El token tiene los permisos de publicación.</p>'}<ul class="pb-l">${data.accounts.map((a) => `<li>${a.ok ? '✓' : '✕'} ${esc(PLATFORMS[a.platform])} · ${esc(a.handle)}${a.ok ? '' : ' <span class="pb-no">sin acceso para publicar</span>'}</li>`).join('')}</ul><p class="muted">Esta revisión no publica nada.</p>`;
    } catch (err) { out.textContent = `No se pudo revisar: ${err.message}`; }
    b.disabled = false;
  });
}
