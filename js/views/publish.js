// Publicación automática: archivos de la pieza, autorización del administrador y cola de publicaciones.
import { esc, modal, toast, confirmBox, PLAT_COLOR, ICONS } from '../ui/components.js';
import { PLATFORMS, FORMATS } from '../core/analytics.js';
import { store } from '../core/store.js';
import { siblings } from '../core/plan-order.js';
import { JOB, NEEDS, audioFor, changesSince, checkPiece, isAuto, jobOf, liveJob, needList, planInstant, planKey, staleJob } from '../core/publish.js';
import { openReady, reloadReminders, remindedOf, reminderOf, setReminder } from './aviso.js';
import { musicHtml, pickSong, songName } from './music.js';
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

export const refreshJobs = () => reload();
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
    const list = needList(x, a);
    ul.innerHTML = `${list.map(([t, ok, why]) => `<li class="${ok ? 'ok' : ''}"><i>${ok ? '✓' : '○'}</i>${esc(t)}${!ok && why && why !== 'Está vacío.' ? `<small>${esc(why)}</small>` : ''}</li>`).join('')}${w.map((t) => `<li class="pb-warn"><i>!</i><span>${esc(t)}</span></li>`).join('')}`;
  };
  // Música: aparece solo si la pieza es un reel y sale en Instagram.
  const music = () => {
    const box = host.querySelector('#pbMu'); if (!box) return; const x = o.now(); const ids = [...new Set([x.account_id, ...[...o.form.querySelectorAll('[data-multi]:checked')].map((c) => c.dataset.multi)])]; const accs = ids.map(accOf).filter(Boolean); const ig = accs.find((a) => a.platform === 'instagram' && a.api_enabled);
    if (!ig || !['reel', 'video'].includes(x.format) || !store.planHas('audio')) { box.innerHTML = ''; return; }
    const saved = o.saved(); const out = saved && siblings(store.state.content_plan || [], saved).some((y) => ['publicando', 'publicado', 'revisar'].includes(jobOf(store.state.publish_jobs, y.id)?.status));
    box.innerHTML = musicHtml(r.audio, accs.some((a) => a.platform === 'facebook'), !!o.turnOn && !out);
    box.querySelector('#muPick')?.addEventListener('click', async () => { const a = await pickSong(ig.id, r.audio); if (a) { r.audio = a; o.touch(); music(); } });
    box.querySelector('#muDel')?.addEventListener('click', () => { r.audio = null; o.touch(); music(); });
  };
  const one = () => r.media.length === 1 && o.now().format !== 'carrusel'; // un solo archivo: subir otro lo reemplaza
  const draw = async () => {
    url = await links(r.media); if (!host.isConnected) return; const busy = r._busy || '';
    const saved = o.saved(); const rows = saved ? siblings(store.state.content_plan || [], saved) : [];
    const running = rows.some((x) => ['publicando', 'publicado', 'revisar'].includes(jobOf(store.state.publish_jobs, x.id)?.status));
    const line = (x) => {
      const j = jobOf(store.state.publish_jobs, x.id); const live = liveJob(store.state.publish_jobs, x);
      if (!isAuto(x.platform)) return tiktokLine(x);
      if (live) return `<li><b>${esc(accName(x.account_id))}</b> ${chip(live)} <span class="small">${live.status === 'programado' ? `${ecTime(live.scheduled_at)} · ${esc(live.approved_by_name || '')}` : live.status === 'publicado' ? `${ecTime(live.published_at)} ${safeUrl(live.permalink) ? `<a href="${esc(live.permalink)}" target="_blank" rel="noopener">ver ↗</a>` : ''}` : esc(live.last_error || '')}</span>${live.status === 'revisar' && store.isAdmin() ? jobActs(live) : ''}</li>`;
      return j && j.status !== 'publicado' ? `<li><b>${esc(accName(x.account_id))}</b> ${chip(j.status === 'programado' ? { status: 'cancelado' } : j)} <span class="small">${esc(j.status === 'programado' ? 'La pieza cambió después de autorizarla' : j.last_error || '')}</span></li>` : '';
    };
    const autos = rows.filter((x) => isAuto(x.platform)); const live = autos.map((x) => liveJob(store.state.publish_jobs, x)).filter((j) => j?.status === 'programado'); const done = autos.some((x) => liveJob(store.state.publish_jobs, x)?.status === 'publicado');
    const lines = rows.map(line).join('');
    art.innerHTML = `${r.media.length ? `<div class="pb-ms ${r.media.length === 1 ? 'is-one' : ''}">${mediaHtml(r.media, url, !running)}</div>` : ''}
      ${running ? '' : `<label class="pb-drop ${busy ? 'is-busy' : ''} ${r.media.length ? 'is-mini' : ''}">${r.media.length ? '' : ICONS.upload}<b>${busy || (one() ? 'Cambiar archivo' : r.media.length ? '+ Otro archivo' : 'Suba el arte o video')}</b>${r.media.length && !busy ? '' : `<span>${esc(NEEDS[o.now().format] || '')}</span>`}<input type="file" accept="image/*,video/mp4,video/quicktime" multiple hidden ${busy ? 'disabled' : ''}></label>`}`;
    const av = remindedOf(rows); const avText = (xs) => { const g = reminderOf(xs[0].id); return g.sent_key === planKey(xs[0]) ? (g.devices ? `Avisado el ${ecTime(g.sent_at)} · falta publicarla` : g.last_error || 'Enviando el aviso') : `Encendido · avisa el ${ecTime(planInstant(xs[0]))}`; };
    host.innerHTML = `<div class="pb ${live.length || av.length ? 'is-on' : ''}"><label class="sw"><input type="checkbox" role="switch" id="pbSw" ${live.length || done ? 'checked' : ''} ${o.turnOn && !running ? '' : 'disabled'}><i></i><span><b>Automatizado</b><small>${done ? 'Ya se publicó' : running ? 'Publicando' : live.length ? `Encendido · sale el ${ecTime(live[0].scheduled_at)}` : o.turnOn ? 'Apagado' : 'Pida el permiso al administrador'}</small></span></label>
      ${o.remind || av.length ? `<label class="sw"><input type="checkbox" role="switch" id="pbAv" ${av.length ? 'checked' : ''} ${o.remind && !running ? '' : 'disabled'}><i></i><span><b>Con música, avisarme al celular</b><small>${av.length ? avText(av) : 'Usted elige la canción y publica desde su celular'}</small></span></label>${av.length ? '<button type="button" class="btn sm" id="pbReady">Ver cómo queda lista</button>' : ''}` : ''}
      <div id="pbMu"></div><ul class="pb-need"></ul>${lines ? `<ul class="pb-l">${lines}</ul>` : ''}</div>`;
    const sw = host.querySelector('#pbSw'); sw.addEventListener('input', (e) => e.stopPropagation());
    sw.addEventListener('change', async (e) => {
      e.stopPropagation(); const on = sw.checked; sw.checked = !on; sw.disabled = true; // solo cambia cuando de verdad quedó programado o cancelado
      if (on) { host.dataset.tried = '1'; await o.turnOn(); } else { try { for (const j of live) await rpc('cancel_publish', { p_job: j.id }); toast('Automatización apagada: no saldrá', 'ok'); } catch (err) { toast(err.message, 'err'); } }
      if (host.isConnected) draw();
    });
    music(); const avSw = host.querySelector('#pbAv'); avSw?.addEventListener('input', (e) => e.stopPropagation());
    avSw?.addEventListener('change', async (e) => { e.stopPropagation(); const on = avSw.checked; avSw.checked = !on; avSw.disabled = true; await o.remind(on, av); if (host.isConnected) draw(); });
    host.querySelector('#pbReady')?.addEventListener('click', () => openReady(av[0].id, () => draw()));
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
    bindJobActs(host, draw);
  };
  for (const ev of ['input', 'change']) o.form.addEventListener(ev, () => setTimeout(() => { need(); if (ev === 'change') music(); })); // después de que el editor anote que hay cambios
  await draw(); await Promise.all([reload(), reloadReminders()]); if (host.isConnected && !r._busy) draw();
}

/** Cuentas en grande: a quién pertenece el post. */
export const whoHtml = (rows) => `<div class="pb-who">${rows.map((r) => { const a = accOf(r.account_id); return a ? `<div style="--pc:${PLAT_COLOR[a.platform]}"><small>${PLATFORMS[a.platform]}${isAuto(a.platform) ? '' : ' · a mano'}</small><b>${esc(a.handle)}</b></div>` : ''; }).join('')}</div>`;

/** Resumen de lo que va a salir (cuentas, copy, arte y hora). Al aceptar se enciende y queda programado, en un solo paso.
 *  rows: la misma pieza en una o varias cuentas. o.save: la guarda al aceptar y devuelve las filas guardadas (o null). o.manual: filas que van a mano. */
export async function askAuthorize(rows, now = false, o = {}) {
  if (!isOn() && !store.isAdmin()) { await reload(); if (!isOn()) { toast('El administrador detuvo la automatización.', 'err'); return false; } }
  const x = rows[0]; const w = [...new Set(rows.flatMap((r) => checkPiece({ ...r, status: 'aprobado' }, accOf(r.account_id)).warn))]; const url = await links(x.media || []);
  const old = !now && staleJob(store.state.publish_jobs, x); const diff = old ? changesSince(old, x, accName, (f) => FORMATS[f] || f) : [];
  const tune = rows.find(audioFor); const held = isOn() ? 0 : (store.state.publish_jobs || []).filter((j) => j.status === 'programado' && !rows.some((r) => r.id === j.plan_id)).length;
  const ok = await confirmBox(now ? 'Publicar ahora' : old ? '¿Actualizar la publicación?' : '¿Seguro que quiere automatizarlo?', `${old ? `<b>${esc(x.title)}</b> ya estaba programada y ${diff.length ? 'cambió' : 'se modificó'}. Mientras no la actualice, no saldrá.` : now ? 'Sale <b>en los próximos minutos</b>, a la vista de todos.' : 'Saldrá solo, a la vista de todos.'}</p>
    ${diff.length ? `<table class="tbl pb-diff"><thead><tr><th></th><th>Antes</th><th>Ahora</th></tr></thead><tbody>${diff.map((d) => `<tr>${d.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table>` : ''}
    ${whoHtml([...rows, ...(o.manual || [])])}<p class="pb-when">${now ? 'Ahora' : ecTime(planInstant(x))} · ${esc(FORMATS[x.format] || x.format)}</p>
    <div class="pb-ms">${mediaHtml(x.media || [], url, false)}</div><div class="pb-cap">${x.format === 'historia' ? '<i class="muted">Las historias salen sin texto.</i>' : esc(x.copy || '(sin texto)')}</div>${tune ? `<p class="pb-tune">${ICONS.music} <b>${esc(songName(tune.audio))}</b> ${tune.audio.mode === 'fondo' ? 'de fondo' : 'como música principal'}${rows.some((r) => r.platform === 'facebook') ? '. Solo en Instagram: en Facebook sale con el sonido del video' : ''}.</p>` : ''}${w.length ? `<p class="small pb-warn">${w.map(esc).join(' ')}</p>` : ''}${held ? `<p class="small pb-warn">La automatización estaba detenida: al aceptar también se ${held === 1 ? 'reanuda 1 publicación que quedó programada' : `reanudan ${held} publicaciones que quedaron programadas`}.</p>` : ''}<p>`, now ? 'Publicar ahora' : old ? 'Sí, actualizar' : 'Sí, automatizar');
  if (!ok) { if (old && !o.save) toast('Quedó sin programar. Puede actualizarla en Planificación › Publicación.'); return false; }
  const bad = [];
  try { if (o.save) { rows = await o.save(); if (!rows) return false; } if (!isOn()) await rpc('set_publishing', { p_on: true }); } catch (e) { toast(`No se pudo programar: ${e.message}`, 'err'); return false; }
  for (const r of rows) try { await rpc('authorize_publish', { p_plan: r.id, p_caption: r.copy || '', p_media: r.media || [], p_key: planKey(r), p_now: now }); store.state.content_plan = store.state.content_plan.map((c) => (c.id === r.id ? { ...c, status: 'aprobado' } : c)); } catch (e) { bad.push(`${accName(r.account_id)}: ${e.message}`); }
  await reloadReminders(); // si tenía aviso al celular, la base lo quitó: sale sola
  if (bad.length) toast(bad.join(' · '), 'err'); else toast(now ? 'En cola: sale en los próximos minutos' : old ? 'Publicación actualizada' : `Automatizada: sale el ${ecTime(planInstant(x))}`, 'ok');
  return true;
}

/** Menú rápido de una pieza en los calendarios: abrir, desprogramar o borrar. Actúa sobre la pieza en todas sus cuentas. */
export function pieceMenu(anchor, id, { open, after }) {
  document.querySelector('.pl-menu')?.remove();
  const r = (store.state.content_plan || []).find((x) => x.id === id); if (!r) return;
  const rows = siblings(store.state.content_plan, r); const jobs = () => rows.map((x) => liveJob(store.state.publish_jobs, x)).filter(Boolean); const on = jobs().filter((j) => j.status === 'programado'); const av = remindedOf(rows);
  const out = jobs().some((j) => j.status === 'publicado') || rows.some((x) => x.status === 'publicado');
  const m = document.createElement('div'); m.className = 'pl-menu'; m.setAttribute('role', 'menu');
  m.innerHTML = `<button type="button" role="menuitem" data-pm="open">${ICONS.file}Abrir</button>${av.length ? `<button type="button" role="menuitem" data-pm="ready">${ICONS.bell}Publicar con música</button>` : ''}${(on.length || av.length) && store.canAutomate() ? `<button type="button" role="menuitem" data-pm="off">${ICONS.clockoff}Desprogramar</button>` : ''}<button type="button" role="menuitem" class="is-del" data-pm="del">${ICONS.trash}Borrar</button>`;
  document.body.append(m); const b = anchor.getBoundingClientRect();
  m.style.left = `${Math.max(8, Math.min(b.left, innerWidth - m.offsetWidth - 8))}px`; m.style.top = `${b.bottom + m.offsetHeight + 8 > innerHeight ? b.top - m.offsetHeight - 4 : b.bottom + 4}px`;
  const close = () => { m.remove(); removeEventListener('pointerdown', away, true); removeEventListener('keydown', key, true); removeEventListener('scroll', moved, true); };
  const moved = () => { if (Math.abs(anchor.getBoundingClientRect().top - b.top) > 40) close(); };
  const away = (e) => { if (!m.contains(e.target)) close(); }; const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } };
  addEventListener('pointerdown', away, true); addEventListener('keydown', key, true); addEventListener('scroll', moved, true); m.querySelector('button').focus({ preventScroll: true });
  const where = (xs) => esc(xs.map((x) => accName(x.account_id)).join(', '));
  m.addEventListener('click', async (e) => {
    const k = e.target.closest('[data-pm]')?.dataset.pm; if (!k) return; close();
    if (k === 'open') { open(r); return; }
    if (k === 'ready') { openReady(av[0].id, after); return; }
    if (k === 'off') {
      if (!(await confirmBox('Desprogramar', `<b>${esc(r.title)}</b> no saldrá en ${where(on.length ? on : av)}. La pieza sigue en el calendario y puede volver a automatizarla.`, 'Desprogramar'))) return;
      const bad = []; for (const j of on) try { await rpc('cancel_publish', { p_job: j.id }); } catch (err) { bad.push(err.message); }
      if (av.length && !(await setReminder(av, false))) return after();
      if (bad.length) toast(bad.join(' '), 'err'); else toast('Desprogramada: no saldrá', 'ok');
    } else {
      if (canPublish()) await reload(); // pudo empezar a salir mientras esta pantalla estaba abierta
      if (jobs().some((j) => ['publicando', 'revisar'].includes(j.status))) { toast('Esta pieza está saliendo en este momento. Espere a que termine.', 'err'); after(); return; }
      if (!(await confirmBox('Borrar pieza', out ? `<b>${esc(r.title)}</b> se borra solo del calendario de ARTI. <b>La publicación sigue en la red</b>: para quitarla, bórrela en Instagram o Facebook.` : `<b>${esc(r.title)}</b> se borra del calendario en ${where(rows)}${on.length ? ' y <b>ya no saldrá</b>' : ''}. No se puede deshacer.`, 'Borrar', true))) return;
      try { for (const x of rows) await store.deletePlan(x.id); if (canPublish()) await reload(); toast('Pieza borrada', 'ok'); } catch (err) { toast(`No se pudo borrar: ${err.message}`, 'err'); }
    }
    after();
  });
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
  if (!store.canAutomate()) { toast('Esta pieza estaba programada y se detuvo por el cambio. Alguien con permiso debe actualizarla.'); view.rerender(); return; }
  const groups = new Map(); for (const r of st) { const k = `${r.multi_id || r.id}|${r.format}`; groups.set(k, [...(groups.get(k) || []), r]); }
  for (const g of groups.values()) {
    const stop = [...new Set(g.flatMap((r) => checkPiece({ ...r, status: 'aprobado' }, accOf(r.account_id)).stop))];
    if (stop.length) toast(`"${g[0].title}" estaba programada y se detuvo. ${stop.join(' ')}`, 'err'); else await askAuthorize(g);
  }
  view.rerender();
}
/** Aviso arriba de Planificación: piezas programadas que alguien cambió y esperan al administrador. */
export function updateNotice() {
  if (!canPublish()) return '';
  const xs = (store.state.content_plan || []).filter((r) => r.status !== 'publicado' && staleJob(store.state.publish_jobs, r)); if (!xs.length) return tiktokNotice();
  return `${tiktokNotice()}<div class="pl-note warn"><div><b>${xs.length === 1 ? '1 publicación programada cambió' : `${xs.length} publicaciones programadas cambiaron`} y no ${xs.length === 1 ? 'saldrá' : 'saldrán'} hasta actualizarse.</b> ${store.canAutomate() ? '<button class="btn sm" data-pltab="pub">Revisar</button>' : ''}</div></div>`;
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
    ${safeUrl(j.permalink) ? `<a href="${esc(j.permalink)}" target="_blank" rel="noopener">ver ↗</a>` : ''}${r ? ` <button class="btn ghost sm" data-plan="${esc(r.id)}">Abrir pieza</button>` : ''}${j.last_error ? `<span class="small pb-no">${esc(j.last_error)}</span>` : ''}${store.canAutomate() ? (j.status === 'revisar' && !store.isAdmin() ? '' : jobActs(j)) + (r && staleJob(jobs, r) ? (() => { const no = checkPiece(r, accOf(r.account_id)).stop; return no.length ? `<span class="small pb-no">${no.map(esc).join(' ')}</span>` : `<button class="btn primary sm" data-pbupd="${esc(r.id)}">Actualizar</button>`; })() : '') : ''}</li>`; };
  const box = (t, xs, none) => `<div class="card" style="margin-top:14px"><h3>${t}${xs.length ? ` (${xs.length})` : ''}</h3>${xs.length ? `<ul class="pb-l">${xs.map(item).join('')}</ul>` : `<p class="small muted">${none}</p>`}</div>`;
  return `${isOn() ? '' : (store.state.publish_jobs || []).some((j) => j.status === 'programado') ? '<div class="pl-note warn"><div><b>La automatización está detenida.</b> Lo programado no saldrá hasta que un administrador la reanude en Configuración › Integraciones API o automatice otra pieza.</div></div>' : ''}
    ${readyHtml()}${box('Necesitan atención', by(['revisar', 'error', 'cancelado'], -1).slice(0, 30), 'Nada pendiente.')}${box('Programadas', by(['programado', 'publicando']), 'No hay publicaciones programadas. Abra una pieza aprobada, suba el arte y encienda "Automatizado".')}${box('Publicadas', by(['publicado'], -1, 'published_at').slice(0, 30), 'Todavía no se ha publicado nada desde ARTI.')}`;
}
export function bindQueue(el, ctx) {
  bindJobActs(el, () => ctx.rerender()); bindReady(el, ctx); bindTiktok(el, () => ctx.rerender());
  el.querySelectorAll('[data-pbupd]').forEach((b) => b.addEventListener('click', async () => { const r = (store.state.content_plan || []).find((x) => x.id === b.dataset.pbupd); if (r) await askAuthorize([r]); ctx.rerender(); }));
}

/** Tarjeta de Configuración › Integraciones: encender, apagar y revisar permisos sin publicar. */
export function publishCard() {
  if (!canPublish()) return '';
  const st = store.state.publish_settings[0]; const dis = store.isAdmin() ? '' : 'disabled';
  return `<div class="card" style="margin-top:14px"><h3>Publicación automática (Instagram y Facebook)</h3><p class="small muted">No hay que encender nada aquí: cada pieza se automatiza desde Planificación. Quién puede hacerlo se elige en la pestaña Usuarios. Detener todo frena de inmediato lo que aún no empezó a salir.</p>
    <p class="small">Estado: <b>${st.enabled ? 'Activa' : 'Sin actividad'}</b>${st.updated_by_name ? ` · último cambio: ${esc(st.updated_by_name)}, ${ecTime(st.updated_at)}` : ''}</p>
    <div class="row"><button class="btn sm" id="pbCheck" ${dis}>Revisar conexión</button><button class="btn sm ${st.enabled ? 'danger' : ''}" id="pbToggle" ${dis} ${st.enabled || (store.state.publish_jobs || []).some((j) => j.status === 'programado') ? '' : 'hidden'}>${st.enabled ? 'Detener todo' : 'Reanudar lo programado'}</button></div><div id="pbRes" class="small" style="margin-top:8px"></div></div>`;
}
export function bindPublishCard(el, ctx) {
  el.querySelector('#pbToggle')?.addEventListener('click', async () => {
    const on = !isOn();
    if (on && !(await confirmBox('Reanudar lo programado', 'Las piezas que ya estaban programadas volverán a salir solas en las cuentas reales, a su hora.', 'Reanudar'))) return;
    try { await rpc('set_publishing', { p_on: on }); toast(on ? 'Reanudada' : 'Detenida: no saldrá nada', 'ok'); } catch (e) { toast(e.message, 'err'); } ctx.rerender();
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
