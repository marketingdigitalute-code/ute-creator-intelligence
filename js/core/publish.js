// Publicación automática (lógica pura, sin pantalla). Las reglas que protegen las cuentas están en la base
// (supabase/auto-publish.sql); aquí solo se explican antes de enviar para que el error no llegue tarde.
export const JOB = { programado: ['Programada', '#0F4495'], publicando: ['Publicando…', '#D97745'], publicado: ['Publicada', '#2F7D5B'], error: ['No salió', '#C2412D'], revisar: ['Revisar en la red', '#C2412D'], cancelado: ['Autorización anulada', '#9A948A'] };
export const planKey = (r) => `${r.planned_date} ${r.planned_time || ''}`;
export const isAuto = (platform) => platform === 'instagram' || platform === 'facebook';
const isVid = (m) => (m.type || '').startsWith('video/');
/** Ecuador no tiene horario de verano: siempre UTC-5. */
export const planInstant = (r) => new Date(`${r.planned_date}T${r.planned_time || '00:00'}:00-05:00`);

/** Última autorización de una pieza. */
export const jobOf = (jobs, planId) => (jobs || []).filter((j) => j.plan_id === planId).sort((a, b) => (a.approved_at < b.approved_at ? 1 : -1))[0] || null;
/** ¿Hay una publicación viva? Si la pieza cambió después de autorizarla, la base ya la anuló aunque la pantalla no se haya recargado. */
export function liveJob(jobs, r) {
  const j = jobOf(jobs, r.id); if (!j || ['error', 'cancelado'].includes(j.status)) return null;
  if (j.status === 'programado' && (j.caption !== (r.copy || '') || j.planned_key !== planKey(r) || j.format !== r.format || j.account_id !== r.account_id || j.media.map((m) => m.path).join() !== (r.media || []).map((m) => m.path).join())) return null;
  return j;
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
  const files = (m) => (m || []).map((x) => x.path).join();
  if (files(j.media) !== files(r.media)) out.push(['Arte o video', (j.media || []).map((x) => x.name || 'archivo').join(', '), (r.media || []).map((x) => x.name || 'archivo').join(', ') || '(sin archivo)']);
  return out;
}

/** Qué impide programar una pieza (stop) y qué podría hacer que la red la rechace (warn). */
export function checkPiece(r, acc, now = new Date()) {
  const stop = [], warn = []; const media = r.media || [], vids = media.filter(isVid), p = acc?.platform || r.platform, ig = p === 'instagram';
  if (!isAuto(p)) return { stop: ['Esta red no se publica sola.'], warn };
  if (!acc?.api_enabled || !acc.external_id) stop.push('La cuenta no está conectada por API.');
  if (r.status !== 'aprobado') stop.push('Falta marcar la pieza como aprobada.');
  if (!['imagen', 'carrusel', 'reel', 'video', 'historia'].includes(r.format) || (r.format === 'historia' && !ig)) stop.push(r.format === 'historia' ? 'Las historias de Facebook se publican a mano.' : 'Este tipo de contenido no se publica solo.');
  else if (!media.length) stop.push('Falta subir el arte o el video.');
  else if (r.format === 'carrusel') { if (media.length < 2 || media.length > 10) stop.push('Un carrusel lleva de 2 a 10 archivos.'); if (!ig && vids.length) stop.push('En Facebook el carrusel solo admite imágenes.'); }
  else if (media.length > 1) stop.push('Este formato lleva un solo archivo.');
  else if (r.format === 'imagen' && vids.length) stop.push('Un post lleva una imagen; para video elija Reel.');
  else if (['reel', 'video'].includes(r.format) && !vids.length) stop.push('Este formato necesita un video.');
  if (!r.planned_time) stop.push('Falta la hora de publicación.');
  else if (planInstant(r) < now) stop.push('La fecha y hora ya pasaron.');
  if (ig && (r.copy || '').length > 2200) stop.push('El copy supera los 2200 caracteres de Instagram.');
  if (ig && ((r.copy || '').match(/#[\p{L}\p{N}_]+/gu) || []).length > 30) stop.push('Instagram admite hasta 30 hashtags.');
  if (!(r.copy || '').trim() && r.format !== 'historia') warn.push('La pieza no tiene copy: saldrá sin texto.');
  for (const m of media) {
    const ratio = m.w && m.h ? m.w / m.h : null;
    if (ig && !isVid(m) && r.format !== 'historia' && ratio && (ratio < 0.795 || ratio > 1.92)) warn.push('Instagram puede rechazar la imagen: use proporción entre 4:5 y 1.91:1.');
    if (isVid(m) && !ig && m.dur > 90) warn.push('Facebook recomienda reels de hasta 90 segundos y puede rechazar este video.');
    if (isVid(m) && r.format === 'historia' && m.dur > 60) warn.push('Una historia de video dura hasta 60 segundos.');
    if (isVid(m) && m.dur && m.dur < 3) warn.push('El video dura menos de 3 segundos y la red puede rechazarlo.');
  }
  return { stop, warn: [...new Set(warn)] };
}
