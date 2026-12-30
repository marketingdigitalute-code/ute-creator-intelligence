// Aviso al celular: ARTI instalada como app avisa a la hora de la pieza y la deja lista para ponerle música y publicarla.
import { esc, modal, toast, confirmBox, ICONS, PLAT_COLOR } from '../ui/components.js';
import { FORMATS, PLATFORMS } from '../core/analytics.js';
import { store } from '../core/store.js';
import { siblings } from '../core/plan-order.js';
import { accName, accOf, ecTime, links, mediaHtml } from './publish.js';

const plan = () => store.state.content_plan || [];
let ready = false; // la base ya tiene supabase/push-notify.sql
export const canRemind = () => ready;
export const reminderOf = (id) => (store.state.plan_reminders || []).find((r) => r.plan_id === id) || null;
/** El aviso espera su hora (o ya sonó y nadie ha marcado la pieza como publicada). */
export const remindedOf = (rows) => rows.filter((r) => r.status !== 'publicado' && reminderOf(r.id));
export async function reloadReminders() { const { data, error } = await store.supabase.from('plan_reminders').select('*').limit(1000); ready = !error; if (!error) store.state.plan_reminders = data || []; }

// ---------- Este celular ----------
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const phone = () => ios() || /Android/.test(navigator.userAgent);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const works = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let installEvt = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
const sub = async () => (works() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null);
/** ¿Este aparato ya recibe avisos de quien tiene la sesión abierta? */
async function deviceOn() {
  if (!works() || Notification.permission !== 'granted') return false; const s = await sub(); if (!s) return false;
  const { data } = await store.supabase.from('push_subs').select('id').eq('endpoint', s.endpoint).eq('user_id', store.user.id); return !!data?.length;
}
const call = async (mode) => { const { data, error } = await store.supabase.functions.invoke('push-notify', { body: { mode } }); if (error || data?.error) throw new Error(data?.error || 'el servicio de avisos no respondió.'); return data; };
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function turnOnDevice() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('el permiso quedó bloqueado. Actívelo en los ajustes del celular, en Notificaciones.');
  const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; const { key } = await call('key');
  let s = await reg.pushManager.getSubscription(); const old = s?.options?.applicationServerKey;
  if (old && btoa(String.fromCharCode(...new Uint8Array(old))) !== btoa(String.fromCharCode(...bytes(key)))) { await s.unsubscribe(); s = null; }
  s ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); const j = s.toJSON();
  const { error } = await store.supabase.rpc('save_push_sub', { p_endpoint: s.endpoint, p_p256dh: j.keys.p256dh.replace(/=+$/, ''), p_auth: j.keys.auth.replace(/=+$/, ''), p_device: ios() ? 'iPhone' : phone() ? 'Android' : 'Computadora' });
  if (error) throw new Error(error.message);
  if (!(await call('test')).sent) throw new Error('el celular quedó activado, pero el aviso de prueba no llegó. Inténtelo otra vez.');
}

/** Ventana para instalar ARTI y activar los avisos en este aparato. */
export async function openSetup() {
  const on = await deviceOn(); const steps = ios() && !installed()
    ? '<ol><li>En <b>Safari</b>, toque <b>Compartir</b>.</li><li>Elija <b>Agregar a inicio</b>.</li><li>Abra ARTI desde el icono nuevo, entre con su cuenta y toque <b>Avisos al celular</b>.</li></ol><p class="small muted">Hace falta iOS 16.4 o más reciente. Si usa Chrome, abra este enlace en Safari.</p>'
    : !works() ? '<p>Este navegador no recibe avisos. Abra ARTI en Chrome (Android) o Safari (iPhone).</p>'
      : `${phone() ? '' : '<p>Está en una computadora. Para publicar con música, abra ARTI en su <b>celular</b> y active los avisos ahí:</p><div class="av-url">' + esc(location.origin + location.pathname) + '</div>'}<p>${on ? '<b>Este aparato ya recibe los avisos.</b>' : 'A la hora de cada pieza le llega un aviso. Lo toca y la encuentra lista para publicar.'}</p>`;
  const can = works() && (!ios() || installed());
  const m = modal(`<div class="modal-head"><h2>Avisos al celular</h2><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div><div class="av-setup">${steps}</div>
    <div class="row" style="justify-content:flex-end;margin-top:14px">${installEvt && !installed() && phone() ? '<button class="btn" id="avInst">Instalar ARTI</button>' : ''}${can && on ? '<button class="btn" id="avOff">Apagar aquí</button><button class="btn primary" id="avTest">Probar aviso</button>' : can ? `<button class="btn ${phone() ? 'primary' : ''}" id="avOn">Activar avisos${phone() ? '' : ' en esta computadora'}</button>` : ''}</div>`);
  const act = (id, fn, ok) => m.el.querySelector(id)?.addEventListener('click', async (e) => { e.target.disabled = true; try { await fn(); toast(ok, 'ok'); m.close(); } catch (err) { toast(`No se pudo: ${err.message}`, 'err'); e.target.disabled = false; } });
  act('#avOn', turnOnDevice, 'Listo: le acaba de llegar un aviso de prueba'); act('#avTest', async () => { if (!(await call('test')).sent) throw new Error('el aviso no llegó.'); }, 'Aviso de prueba enviado');
  act('#avOff', async () => { const s = await sub(); if (s) { const { error } = await store.supabase.rpc('drop_push_sub', { p_endpoint: s.endpoint }); if (error) throw new Error(error.message); await s.unsubscribe(); } }, 'Avisos apagados en este aparato');
  m.el.querySelector('#avInst')?.addEventListener('click', async () => { const e = installEvt; installEvt = null; await e.prompt(); });
}

/** Enciende o apaga el aviso de una pieza en las cuentas dadas. */
export async function setReminder(rows, on) {
  const bad = []; for (const r of rows) { const { error } = await store.supabase.rpc('set_reminder', { p_plan: r.id, p_on: on }); if (error) bad.push(`${accName(r.account_id)}: ${error.message}`); }
  await reloadReminders(); if (bad.length) { toast(bad.join(' · '), 'err'); return false; } return true;
}

// ---------- Pieza lista para publicar (se abre al tocar el aviso) ----------
const APP = { instagram: ['Instagram', 'https://www.instagram.com/'], facebook: ['Facebook', 'https://www.facebook.com/'], tiktok: ['TikTok', 'https://www.tiktok.com/'] };
const y = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : xs[0]);
const ext = (t) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'video/quicktime': 'mov' }[t] || 'mp4');
export async function openReady(id, after) {
  document.querySelector('.av-ready')?.closest('.overlay')?.remove();
  const r = plan().find((x) => x.id === id); if (!r) { toast('Esta pieza ya no está en el calendario.', 'err'); return; }
  const rows = siblings(plan(), r).filter((x) => APP[x.platform] && (x.id === id || (reminderOf(x.id) && x.status !== 'publicado'))); const story = r.format === 'historia'; const copy = story ? '' : (r.copy || '').trim(); const media = r.media || [];
  const nets = [...new Set(rows.map((x) => APP[x.platform][0]))];
  const m = modal(`<div class="av-ready"><div class="modal-head"><div><h2>${esc(r.title)}</h2><p class="small muted">${esc(FORMATS[r.format] || '')} · ${ecTime(`${r.planned_date}T${r.planned_time || '00:00'}:00-05:00`)}</p></div><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="pb-who">${rows.map((x) => `<div style="--pc:${PLAT_COLOR[x.platform]}"><small>${PLATFORMS[x.platform]}</small><b>${esc(accOf(x.account_id)?.handle || '')}</b></div>`).join('')}</div>
    <div class="pb-ms is-one" id="avM"></div>${copy ? `<div class="pb-cap">${esc(copy)}</div>` : ''}
    <button class="btn primary av-go" id="avGo" disabled>Preparando el archivo…</button>
    <ol class="av-steps"><li>Elija <b>${nets[0]}</b>${story ? ' › <b>Historia</b>' : nets[0] === 'TikTok' ? '' : ' › <b>Publicación</b>'} y revise que sea la cuenta de arriba.</li><li>Ponga la <b>música</b>${copy ? ' y <b>pegue el copy</b> (ya está copiado)' : ''}.</li><li>Publique y vuelva aquí${nets[1] ? ` para repetirlo en <b>${y(nets.slice(1))}</b>` : ''}.</li></ol>
    <div class="row av-more">${copy ? '<button class="btn sm" id="avCopy">Copiar copy</button>' : ''}<button class="btn sm" id="avDown" disabled>Descargar</button></div>
    <button class="btn av-go" id="avDone">Ya la publiqué</button></div>`);
  const q = (s) => m.el.querySelector(s); const clip = async (say) => { try { await navigator.clipboard.writeText(copy); if (say) toast('Copy copiado', 'ok'); } catch { if (say) toast('No se pudo copiar. Selecciónelo a mano.', 'err'); } };
  q('#avCopy')?.addEventListener('click', () => clip(true));
  q('#avDone').addEventListener('click', async (e) => {
    if (!(await confirmBox('¿Ya la publicó?', `Se marcará como publicada en ${esc(rows.map((x) => accName(x.account_id)).join(' y '))}.`, 'Sí, ya salió'))) return;
    e.target.disabled = true; try { for (const x of rows) await store.savePlan({ id: x.id, status: 'publicado' }); toast('Marcada como publicada', 'ok'); m.close(); after?.(); } catch (err) { toast(`No se pudo marcar: ${err.message}`, 'err'); e.target.disabled = false; }
  });
  const url = await links(media); if (!m.el.isConnected) return; q('#avM').innerHTML = mediaHtml(media, url, false);
  let files = []; const go = q('#avGo'), down = q('#avDown');
  const save = () => files.forEach((f) => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); });
  try { files = await Promise.all(media.map(async (x, i) => { const res = await fetch(url[x.path]); if (!res.ok) throw new Error(); return new File([await res.blob()], `arti-${i + 1}.${ext(x.type)}`, { type: x.type }); })); if (!files.length) throw new Error(); } catch { go.textContent = 'El archivo no está disponible'; return; }
  const share = navigator.canShare?.({ files }); go.disabled = down.disabled = false; go.textContent = share ? (nets[1] ? 'Abrir para publicar' : `Abrir en ${nets[0]}`) : 'Descargar y abrir la red';
  down.addEventListener('click', save);
  // El archivo ya está cargado: así el celular abre el menú de compartir con un solo toque.
  go.addEventListener('click', async () => {
    if (copy) clip(false);
    if (!share) { save(); window.open(APP[rows[0].platform][1], '_blank', 'noopener'); return; }
    try { await navigator.share({ files }); } catch (e) { if (e.name !== 'AbortError') toast('El celular no abrió el menú. Use "Descargar" y súbala desde la galería.', 'err'); }
  });
}

/** Arranque: carga los avisos, atiende el toque de una notificación con ARTI ya abierta y mantiene vivo el registro de este celular. */
export async function initAvisos() {
  if (store.mode !== 'supabase') return; await reloadReminders(); if (!ready || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (e) => { if (typeof e.data?.hash === 'string' && /^#(listo\/[\w-]+|planificacion)$/.test(e.data.hash)) { if (location.hash === e.data.hash) dispatchEvent(new Event('hashchange')); else location.hash = e.data.hash; } });
  if (works() && Notification.permission === 'granted') navigator.serviceWorker.register('sw.js').catch(() => {});
}
/** Aviso en Planificación: hay piezas con aviso, pero ningún aparato de esta persona los recibe. */
export async function deviceNotice(host) {
  if (!ready || !(phone() || (store.state.plan_reminders || []).some((r) => r.created_by === store.user.id && !r.sent_at)) || !store.canAutomate()) return;
  const { data } = await store.supabase.from('push_subs').select('id').eq('user_id', store.user.id).limit(1); if (data?.length || !host.isConnected || host.querySelector('.av-n')) return;
  host.insertAdjacentHTML('afterbegin', `<div class="pl-note av-n"><div><b>${ICONS.bell} Active los avisos en su celular</b> para publicar con música a la hora exacta. <button class="btn sm" type="button">Activar</button></div></div>`);
  host.querySelector('.av-n button').addEventListener('click', openSetup);
}
