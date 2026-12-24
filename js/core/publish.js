// Publicación automática (lógica pura, sin pantalla). Las reglas que protegen las cuentas están en la base
// (supabase/auto-publish.sql); aquí solo se explican antes de enviar para que el error no llegue tarde.
export const JOB = { programado: ['Programada', '#0F4495'], publicando: ['Publicando…', '#D97745'], publicado: ['Publicada', '#2F7D5B'], error: ['No salió', '#C2412D'], revisar: ['Revisar en la red', '#C2412D'], cancelado: ['Autorización anulada', '#9A948A'] };
export const planKey = (r) => `${r.planned_date} ${r.planned_time || ''}`;
export const isAuto = (platform) => platform === 'instagram' || platform === 'facebook';
const isVid = (m) => (m.type || '').startsWith('video/');
/** Ecuador no tiene horario de verano: siempre UTC-5. */
export const planInstant = (r) => new Date(`${r.planned_date}T${r.planned_time || '00:00'}:00-05:00`);

/** Margen para programar, en minutos. ARTI revisa la cola cada minuto; al confirmar se acepta algo menos por lo que tarde la persona. */
export const LEAD_MIN = 5;
const EC = 5 * 36e5; const p2 = (n) => String(n).padStart(2, '0');
/** Primer minuto que se puede elegir, en hora de Ecuador. */
export function firstSlot(now = new Date()) {
  const d = new Date(Math.ceil((now.getTime() + LEAD_MIN * 6e4) / 6e4) * 6e4 - EC);
  return { date: d.toISOString().slice(0, 10), h: d.getUTCHours(), m: d.getUTCMinutes() };
}
/** Horas y minutos que ofrece el reloj para un día (y una hora): cualquier minuto desde el primero posible. Los días pasados no ofrecen nada. */
export function slots(date, hour = null, now = new Date()) {
  const f = firstSlot(now); const day = date < f.date ? -1 : date > f.date ? 1 : 0;
  const hours = Array.from({ length: 24 }, (_, i) => i).filter((h) => day > 0 || (day === 0 && h >= f.h)).map(p2);
  const minutes = Array.from({ length: 60 }, (_, i) => i).filter((m) => day > 0 || (day === 0 && (hour === null || +hour > f.h || (+hour === f.h && m >= f.m)))).map(p2);
  return { hours, minutes };
}

/** La canción solo aplica a reels de Instagram: es lo único que admite la API de Meta. */
export const audioFor = (r) => (r.platform === 'instagram' && ['reel', 'video'].includes(r.format) && r.audio?.id ? r.audio : null);
const song = (a) => (a ? `${a.id}|${a.mode || ''}` : '');
/** Última autorización de una pieza. */
export const jobOf = (jobs, planId) => (jobs || []).filter((j) => j.plan_id === planId).sort((a, b) => (a.approved_at < b.approved_at ? 1 : -1))[0] || null;
/** ¿Hay una publicación viva? Si la pieza cambió después de autorizarla, la base ya la anuló aunque la pantalla no se haya recargado. */
export function liveJob(jobs, r) {
  const j = jobOf(jobs, r.id); if (!j || ['error', 'cancelado'].includes(j.status)) return null;
  if (j.status === 'programado' && (j.caption !== (r.copy || '') || j.planned_key !== planKey(r) || j.format !== r.format || j.account_id !== r.account_id || song(j.audio) !== song(audioFor(r)) || j.media.map((m) => m.path).join() !== (r.media || []).map((m) => m.path).join())) return null;
  return j;
}

/** Estado de una pieza para el calendario, sobre todas sus cuentas de Instagram y Facebook: { on, total } o null si nada está programado. */
export function scheduledOf(jobs, rows) {
  const auto = rows.filter((r) => isAuto(r.platform)); const on = auto.filter((r) => ['programado', 'publicando'].includes(liveJob(jobs, r)?.status)).length;
  return on ? { on, total: auto.length } : null;
}
/** Autorización que se detuvo porque la pieza cambió (no la que canceló el administrador). La base guarda ese motivo. */
export function staleJob(jobs, r) {
  const j = jobOf(jobs, r.id); if (!j) return null;
  return (j.status === 'cancelado' && /cambió después/.test(j.last_error || '')) || (j.status === 'programado' && !liveJob(jobs, r)) ? j : null;
}
/** Diferencias entre lo autorizado y la pieza de ahora: [[qué, antes, ahora]]. */
export function changesSince(j, r, accName = (x) => x, fmtName = (x) => x) {
  const out = [];
  if (j.planned_key !== planKey(r)) out.push(['Fecha y hora', j.planned_key, planKey(r).trim()]);
  if (j.account_id !== r.account_id) out.push(['Cuenta', accName(j.account_id), accName(r.account_id)]);
  if (j.format !== r.format) out.push(['Formato', fmtName(j.format), fmtName(r.format)]);
  if (j.caption !== (r.copy || '')) out.push(['Texto', j.caption || '(sin texto)', r.copy || '(sin texto)']);
  const tune = (a) => (a ? `${a.title} (${a.mode === 'fondo' ? 'de fondo' : 'principal'})` : '(sin canción)'); if (song(j.audio) !== song(audioFor(r))) out.push(['Música', tune(j.audio), tune(audioFor(r))]);
  const files = (m) => (m || []).map((x) => x.path).join();
  if (files(j.media) !== files(r.media)) out.push(['Arte o video', (j.media || []).map((x) => x.name || 'archivo').join(', '), (r.media || []).map((x) => x.name || 'archivo').join(', ') || '(sin archivo)']);
  return out;
}

/** Lo que pide la red para cada tipo de post. */
export const NEEDS = {
  imagen: '1 imagen, de 4:5 a 1.91:1', carrusel: 'De 2 a 10 archivos',
  reel: '1 video 9:16, de 3 a 90 s', video: '1 video, de 3 a 90 s', historia: '1 imagen o video 9:16, hasta 60 s', tiktok: '1 video 9:16',
};
/** Lista de lo que ya tiene y lo que le falta a una pieza para salir: [[qué, listo, detalle]]. */
export function needList(r, acc, now = new Date()) {
  const { stop } = checkPiece({ ...r, status: 'aprobado' }, acc, now); const of = (re) => stop.filter((t) => re.test(t)).join(' '); const auto = isAuto(acc?.platform || r.platform);
  const file = of(/arte o el video|archivos|solo archivo|una imagen|necesita un video|solo admite|60 segundos/), text = of(/copy|hashtags|menciones/), when = of(/hora/), type = of(/tipo de contenido/), conn = of(/conectada/);
  const has = !!(r.media || []).length;
  return [
    ['Cuenta', !!acc && !conn, !acc ? 'Elija la cuenta.' : conn], ...(type ? [['Tipo de contenido', false, type]] : []),
    [r.format === 'carrusel' ? 'Archivos' : 'Arte o video', has && !file, file || (has ? '' : 'Falta subir el arte o el video.')],
    ...(r.format === 'historia' ? [] : [['Copy', !!(r.copy || '').trim() && !text, text || ((r.copy || '').trim() ? '' : 'Está vacío.')]]),
    ['Fecha y hora', !!r.planned_date && !!r.planned_time && !when && (auto || planInstant(r) >= now), when || (!r.planned_date || !r.planned_time ? 'Elija el día y la hora.' : !auto && planInstant(r) < now ? 'La fecha y hora ya pasaron.' : '')],
  ];
}

/** Qué impide programar una pieza (stop) y qué podría hacer que la red la rechace (warn). */
export function checkPiece(r, acc, now = new Date()) {
  const stop = [], warn = []; const media = r.media || [], vids = media.filter(isVid), p = acc?.platform || r.platform, ig = p === 'instagram';
  if (!isAuto(p)) return { stop: ['Esta red no se publica sola.'], warn };
  if (!acc?.api_enabled || !acc.external_id) stop.push('La cuenta no está conectada por API.');
  if (r.status !== 'aprobado') stop.push('Falta marcar la pieza como aprobada.');
  if (!['imagen', 'carrusel', 'reel', 'video', 'historia'].includes(r.format)) stop.push('Este tipo de contenido no se publica solo.');
  else if (!media.length) stop.push('Falta subir el arte o el video.');
  else if (r.format === 'carrusel') { if (media.length < 2 || media.length > 10) stop.push('Un carrusel lleva de 2 a 10 archivos.'); if (!ig && vids.length) stop.push('En Facebook el carrusel solo admite imágenes.'); }
  else if (media.length > 1) stop.push('Este formato lleva un solo archivo.');
  else if (r.format === 'imagen' && vids.length) stop.push('Un post lleva una imagen; para video elija Reel.');
  else if (['reel', 'video'].includes(r.format) && !vids.length) stop.push('Este formato necesita un video.');
  if (!r.planned_time) stop.push('Falta la hora de publicación.');
  else if (planInstant(r) < now) stop.push('La fecha y hora ya pasaron.');
  else if (planInstant(r) - now < 2 * 6e4) stop.push(`Elija una hora desde ${LEAD_MIN} minutos en adelante.`);
  if (ig && (r.copy || '').length > 2200) stop.push('El copy supera los 2200 caracteres de Instagram.');
  if (ig && ((r.copy || '').match(/#[\p{L}\p{N}_]+/gu) || []).length > 30) stop.push('Instagram admite hasta 30 hashtags.');
  if (ig && ((r.copy || '').match(/(^|[^\p{L}\p{N}_.])@[\w.]+/gu) || []).length > 20) stop.push('Instagram admite hasta 20 menciones.');
  // Hay piezas donde se anotó la idea en el copy ("Reel donde los estudiantes…"): saldría tal cual a la vista de todos.
  if (r.format !== 'historia' && /^\s*(reel|stor(y|ie)s?|historia|post|carrusel|video)\s+(de|del|donde|sobre|mostrando|con|para|que|en)\b/i.test(r.copy || '')) warn.push('El copy parece la descripción de la idea y se publicaría tal cual. Revíselo.');
  if (!(r.copy || '').trim() && r.format !== 'historia') warn.push('La pieza no tiene copy: saldrá sin texto.');
  for (const m of media) {
    const ratio = m.w && m.h ? m.w / m.h : null;
    if (ig && !isVid(m) && r.format !== 'historia' && ratio && (ratio < 0.795 || ratio > 1.92)) warn.push('Instagram puede rechazar la imagen: use proporción entre 4:5 y 1.91:1.');
    if (isVid(m) && !ig && m.w && (Math.min(m.w, m.h) < 540 || Math.max(m.w, m.h) < 960)) warn.push('Facebook pide un video de al menos 540 × 960 píxeles y puede rechazar este.');
    if ((['reel', 'video'].includes(r.format) || r.format === 'historia') && ratio && ratio > 0.7) warn.push('El archivo no es vertical (9:16): puede salir con franjas o recortado.');
    if (isVid(m) && ig && r.format !== 'historia' && m.dur > 900) warn.push('Instagram admite reels de hasta 15 minutos.');
    if (isVid(m) && !ig && r.format !== 'historia' && m.dur > 90) warn.push('Facebook recomienda reels de hasta 90 segundos y puede rechazar este video.');
    if (isVid(m) && r.format === 'historia' && m.dur > 60) stop.push('Una historia de video dura hasta 60 segundos. Recórtelo.');
    if (isVid(m) && m.dur && m.dur < 3) warn.push('El video dura menos de 3 segundos y la red puede rechazarlo.');
  }
  return { stop, warn: [...new Set(warn)] };
}

/** Cuenta que corresponde a esta en otra red: la que ya se usó junto a ella, o la única de su facultad. Si no está claro devuelve null y elige la persona. */
export function pairAccount(accounts, plan, acc, platform) {
  const xs = accounts.filter((a) => a.platform === platform && a.id !== acc.id); const has = (id) => xs.some((a) => a.id === id);
  const groups = new Set(plan.filter((r) => r.multi_id && r.account_id === acc.id).map((r) => r.multi_id)); const n = new Map();
  for (const r of plan) if (groups.has(r.multi_id) && has(r.account_id)) n.set(r.account_id, (n.get(r.account_id) || 0) + 1);
  const used = [...n].sort((a, b) => b[1] - a[1]); if (used.length && used[0][1] !== used[1]?.[1]) return used[0][0];
  const same = acc.unit_id ? xs.filter((a) => a.unit_id === acc.unit_id) : []; return same.length === 1 ? same[0].id : null;
}
/** Redes donde la pieza todavía no sale y podría salir. */
export function missingPlatforms(accounts, rows) {
  const on = new Set(rows.map((r) => r.platform)); const story = rows[0]?.format === 'historia';
  return ['instagram', 'facebook', 'tiktok'].filter((p) => !on.has(p) && !(story && p === 'tiktok') && accounts.some((a) => a.platform === p));
}

// TikTok se programa a mano en TikTok Studio. La marca queda en el historial de la pieza con la fecha y una huella del contenido:
// si después cambia algo, ARTI sabe que lo programado en TikTok quedó viejo.
const TT = 'Programada en TikTok Studio';
const print = (r) => { let h = 5381; for (const c of `${r.copy || ''}|${(r.media || []).map((m) => m.path).join()}`) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
export const tiktokNote = (r) => `${TT} para ${planKey(r).trim()} (ref. ${print(r)})`;
/** 'pendiente' (sin programar), 'lista' o 'cambio' (se programó y luego cambió la pieza). */
export function tiktokState(events, r) {
  const e = (events || []).filter((x) => x.plan_id === r.id && (x.note || '').startsWith(TT)).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  return !e ? 'pendiente' : e.note === tiktokNote(r) ? 'lista' : 'cambio';
}
