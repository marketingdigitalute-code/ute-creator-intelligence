// Publicación automática: archivos de la pieza, autorización del administrador y cola de publicaciones.
import { esc, modal, toast, confirmBox } from '../ui/components.js';
import { PLATFORMS, FORMATS } from '../core/analytics.js';
import { store } from '../core/store.js';
import { siblings } from '../core/plan-order.js';
import { JOB, checkPiece, isAuto, jobOf, liveJob, planKey } from '../core/publish.js';

const BUCKET = 'plan-media';
/** Solo existe con Supabase y después de ejecutar supabase/auto-publish.sql. */
export const canPublish = () => store.mode === 'supabase' && (store.state.publish_settings || []).length > 0 && store.planHas('media');
const isOn = () => !!store.state.publish_settings?.[0]?.enabled;
const ecTime = (iso) => (iso ? new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '');
const accOf = (id) => store.state.accounts.find((a) => a.id === id);
const accName = (id) => { const a = accOf(id); return a ? `${PLATFORMS[a.platform]} · ${a.handle}` : ''; };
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
async function links(media) {
  if (!media.length) return {};
  const { data } = await store.supabase.storage.from(BUCKET).createSignedUrls(media.map((m) => m.path), 3600);
  return Object.fromEntries((data || []).filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl]));
}
const mediaHtml = (media, url, edit) => media.map((m, i) => `<figure class="pb-m">${!url[m.path] ? '<div class="pb-x small muted">Archivo no disponible</div>' : m.type.startsWith('video/') ? `<video src="${esc(url[m.path])}" controls preload="metadata"></video>` : `<img src="${esc(url[m.path])}" alt="${esc(m.name)}">`}
  <figcaption class="small"><span title="${esc(m.name)}">${media.length > 1 ? `${i + 1}. ` : ''}${esc(m.name)}</span>${edit ? `${i ? `<button type="button" class="btn ghost sm" data-pbup="${i}" aria-label="Mover antes">‹</button>` : ''}<button type="button" class="btn ghost sm" data-pbdel="${i}" aria-label="Quitar archivo">✕</button>` : ''}</figcaption></figure>`).join('');

/** Sección del editor de piezas. o = { r, saved, isDirty, touch, done }: r es la pieza en edición; saved(), la guardada (o null si es nueva). */
export async function mountPublish(host, o) {
  if (!host || !canPublish()) return;
  const { r } = o; r.media = r.media || []; let busy = '';
  const draw = async () => {
    const url = await links(r.media); if (!host.isConnected) return;
    const saved = o.saved(); const rows = saved ? siblings(store.state.content_plan || [], saved) : [];
    const running = rows.some((x) => ['publicando', 'publicado', 'revisar'].includes(jobOf(store.state.publish_jobs, x.id)?.status));
    const line = (x) => {
      const a = accOf(x.account_id); const j = jobOf(store.state.publish_jobs, x.id); const live = liveJob(store.state.publish_jobs, x); const c = checkPiece(x, a);
      if (!isAuto(x.platform)) return `<li><b>${esc(accName(x.account_id))}</b> <span class="small muted">TikTok no acepta esta vía para cuentas propias. Prográmela en TikTok Studio:</span>
        <span class="row pb-acts"><button type="button" class="btn sm" data-pbcopy>Copiar copy</button>${r.media[0] && url[r.media[0].path] ? `<a class="btn sm" href="${esc(url[r.media[0].path])}" target="_blank" rel="noopener" download>Abrir archivo</a>` : ''}<a class="btn sm" href="https://www.tiktok.com/tiktokstudio/upload" target="_blank" rel="noopener">TikTok Studio ↗</a></span></li>`;
      if (live) return `<li><b>${esc(accName(x.account_id))}</b> ${chip(live)} <span class="small">${live.status === 'programado' ? `Sale el ${ecTime(live.scheduled_at)}. Autorizó ${esc(live.approved_by_name || 'un administrador')}.` : live.status === 'publicado' ? `${ecTime(live.published_at)} ${safeUrl(live.permalink) ? `<a href="${esc(live.permalink)}" target="_blank" rel="noopener">ver ↗</a>` : ''}` : esc(live.last_error || '')}</span>${store.isAdmin() ? jobActs(live) : ''}</li>`;
      const past = c.stop.filter((t) => t !== 'La fecha y hora ya pasaron.').length === 0;
      return `<li><b>${esc(accName(x.account_id))}</b> ${j && j.status !== 'publicado' ? `${chip(j.status === 'programado' ? { status: 'cancelado' } : j)} <span class="small">${esc(j.status === 'programado' ? 'La pieza cambió después de autorizarla' : j.last_error || '')}</span>` : ''}
        ${c.stop.length ? `<span class="small pb-no">${c.stop.map(esc).join(' ')}</span>` : ''}${c.warn.length ? `<span class="small pb-warn">${c.warn.map(esc).join(' ')}</span>` : ''}
        ${store.isAdmin() && past ? `<span class="row pb-acts">${!c.stop.length ? `<button type="button" class="btn primary sm" data-pbgo="${esc(x.id)}">Autorizar y programar</button>` : ''}<button type="button" class="btn sm" data-pbnow="${esc(x.id)}">Publicar ahora</button></span>` : ''}</li>`;
    };
    host.innerHTML = `<div class="pb"><div class="small" style="font-weight:700">Arte o video para publicar</div>
      <div class="pb-ms">${mediaHtml(r.media, url, !running)}${running ? '' : `<label class="btn sm pb-add">${busy || '+ Subir archivo'}<input type="file" accept="image/*,video/mp4,video/quicktime" multiple hidden ${busy ? 'disabled' : ''}></label>`}</div>
      ${rows.length ? `<div class="small" style="font-weight:700;margin-top:10px">Publicación automática</div>${isOn() ? '' : '<p class="small pb-warn">Está apagada. Un administrador la enciende en Configuración › Integraciones API.</p>'}
        <ul class="pb-l">${rows.map(line).join('')}</ul>${store.isAdmin() ? '' : '<p class="small muted">Solo el administrador autoriza lo que se publica. Si cambia una pieza ya autorizada, tendrá que autorizarla otra vez.</p>'}` : '<p class="small muted">Guarde la pieza para poder programarla.</p>'}</div>`;
    host.querySelector('input[type=file]')?.addEventListener('change', async (e) => {
      const files = [...e.target.files]; o.touch();
      for (const [i, f] of files.entries()) { busy = `Subiendo ${i + 1} de ${files.length}…`; await draw(); try { r.media = [...r.media, await upload(f)]; } catch (err) { toast(`${f.name}: ${err.message}`, 'err'); } }
      busy = ''; await draw(); toast('Pulse Guardar para dejar los archivos en la pieza.');
    });
    host.querySelectorAll('[data-pbdel]').forEach((b) => b.addEventListener('click', () => { r.media = r.media.filter((_, i) => i !== +b.dataset.pbdel); o.touch(); draw(); }));
    host.querySelectorAll('[data-pbup]').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.pbup; const m = [...r.media]; [m[i - 1], m[i]] = [m[i], m[i - 1]]; r.media = m; o.touch(); draw(); }));
    host.querySelector('[data-pbcopy]')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(rows[0]?.copy || ''); toast('Copy copiado', 'ok'); } catch { toast('No se pudo copiar. Selecciónelo a mano.', 'err'); } });
    host.querySelectorAll('[data-pbgo],[data-pbnow]').forEach((b) => b.addEventListener('click', () => authorize(rows.find((x) => x.id === (b.dataset.pbgo || b.dataset.pbnow)), !!b.dataset.pbnow)));
    bindJobActs(host, draw);
  };
  const authorize = async (x, now) => {
    if (busy) return toast('Espere a que termine de subir el archivo.');
    if (o.isDirty()) return toast('Guarde primero los cambios de la pieza y vuelva a abrirla.');
    if (!isOn()) return toast('La publicación automática está apagada. Enciéndala en Configuración › Integraciones API.', 'err');
    const w = checkPiece(x, accOf(x.account_id)).warn; const url = await links(x.media || []);
    const ok = await confirmBox(now ? 'Publicar ahora' : 'Autorizar y programar', `Se publicará en <b>${esc(accName(x.account_id))}</b> como ${esc(FORMATS[x.format] || x.format)} ${now ? '<b>en los próximos minutos</b>' : `el <b>${ecTime(new Date(`${planKey(x).replace(' ', 'T')}:00-05:00`))}</b>`}, a la vista de todos.</p>
      <div class="pb-ms">${mediaHtml(x.media || [], url, false)}</div><div class="pb-cap">${x.format === 'historia' ? '<i class="muted">Las historias salen sin texto.</i>' : esc(x.copy || '(sin texto)')}</div>${w.length ? `<p class="small pb-warn">${w.map(esc).join(' ')}</p>` : ''}<p class="small muted">Si alguien cambia el texto, el archivo, la cuenta o la hora, esta autorización se anula.`, now ? 'Publicar ahora' : 'Autorizar');
    if (!ok) return;
    try { await rpc('authorize_publish', { p_plan: x.id, p_caption: x.copy || '', p_media: x.media || [], p_key: planKey(x), p_now: now }); toast(now ? 'En cola: sale en los próximos minutos' : 'Programada', 'ok'); } catch (e) { toast(e.message, 'err'); }
    draw();
  };
  await draw(); await reload(); if (host.isConnected && !busy) draw();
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
    ${safeUrl(j.permalink) ? `<a href="${esc(j.permalink)}" target="_blank" rel="noopener">ver ↗</a>` : ''}${r ? ` <button class="btn ghost sm" data-plan="${esc(r.id)}">Abrir pieza</button>` : ''}${j.last_error ? `<span class="small pb-no">${esc(j.last_error)}</span>` : ''}${store.isAdmin() ? jobActs(j) : ''}</li>`; };
  const box = (t, xs, none) => `<div class="card" style="margin-top:14px"><h3>${t}${xs.length ? ` (${xs.length})` : ''}</h3>${xs.length ? `<ul class="pb-l">${xs.map(item).join('')}</ul>` : `<p class="small muted">${none}</p>`}</div>`;
  return `${isOn() ? '' : '<div class="banner binfo"><div><b>La publicación automática está apagada.</b> No saldrá nada hasta que un administrador la encienda en Configuración › Integraciones API.</div></div>'}
    ${box('Necesitan atención', by(['revisar', 'error', 'cancelado'], -1).slice(0, 30), 'Nada pendiente.')}${box('Programadas', by(['programado', 'publicando']), 'No hay publicaciones programadas. Abra una pieza aprobada, suba el arte y pulse "Autorizar y programar".')}${box('Publicadas', by(['publicado'], -1, 'published_at').slice(0, 30), 'Todavía no se ha publicado nada desde ARTI.')}`;
}
export const bindQueue = (el, ctx) => bindJobActs(el, () => ctx.rerender());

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
