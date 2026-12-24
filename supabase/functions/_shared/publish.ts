// Publicación en Instagram y Facebook: pasos contra la API de Meta.
// Sin dependencias de Deno para poder probarlo con node --test.
// Cada llamada avanza una publicación un paso y devuelve qué guardar. El avance queda en "step": si la función se corta,
// la siguiente corrida retoma desde ahí. Antes del paso que hace pública la pieza se guarda step.publishing = true;
// si no llega respuesta, se le pregunta a Meta si salió, y nunca se repite a ciegas.
export class MetaError extends Error {
  code: number; transient: boolean;
  constructor(msg: string, code: number, transient: boolean) { super(msg); this.code = code; this.transient = transient; }
}
/** No hubo respuesta clara de Meta (corte de red o tiempo agotado): no se sabe si la acción se hizo. */
export class NoAnswer extends Error {}

export type Job = { id: string; platform: string; format: string; caption: string; media: { path: string; type: string }[]; step: any; audio?: { id: string; mode?: string } | null };
export type Ctx = { page: string; token: string; url: (path: string) => Promise<string>; save: (step: any) => Promise<void>; graph: string; upload: string };
export type Result = { status: 'publicando' | 'publicado' | 'revisar'; step: any; wait?: number; external_id?: string | null; permalink?: string | null; note?: string };

const RETRY = new Set([1, 2, 4, 17, 32, 341, 613]);
export async function call(url: string, init: RequestInit = {}) {
  let r: Response, b: any;
  try { r = await fetch(url, { signal: AbortSignal.timeout(60000), ...init }); b = await r.json(); }
  catch (e) { throw new NoAnswer((e as Error).message); }
  if (b?.error) throw new MetaError(b.error.error_user_msg || b.error.message || 'Error de Meta', Number(b.error.code) || 0, !!b.error.is_transient || RETRY.has(Number(b.error.code)));
  if (!r.ok) { if (r.status >= 500) throw new NoAnswer(`Meta respondió ${r.status}`); throw new MetaError(`Meta respondió ${r.status}: ${JSON.stringify(b).slice(0, 200)}`, r.status, false); }
  return b;
}
const get = (c: Ctx, path: string, fields: string) => call(`${c.graph}/${path}?${new URLSearchParams({ fields, access_token: c.token })}`);
const post = (c: Ctx, path: string, p: Record<string, string>) => call(`${c.graph}/${path}`, { method: 'POST', body: new URLSearchParams({ ...p, access_token: c.token }) });
const isVideo = (m: { type: string }) => m.type.startsWith('video/');

/** Canción de un reel. Meta pide volúmenes de 1 a 100: "principal" deja el sonido del video casi en silencio. */
const tune = (a: Job['audio']): Record<string, string> => (a?.id ? { audio_configuration: JSON.stringify({ audio_id: a.id, ...(a.mode === 'fondo' ? { audio_volume: 25, video_volume: 100 } : { audio_volume: 100, video_volume: 1 }) }) } : {});
/** Música que Instagram autoriza para publicar desde otras apps. Sin texto, devuelve lo que está en tendencia. */
export async function searchAudio(c: Pick<Ctx, 'page' | 'token' | 'graph'>, q: string) {
  const r = await call(`${c.graph}/ig_audio?${new URLSearchParams({ audio_type: 'music', user_id: c.page, ...(q ? { search_query: q } : {}), access_token: c.token })}`);
  return (r.audio || r.data || []).filter((a: any) => a.audio_id && a.title).slice(0, 40).map((a: any) => ({ id: String(a.audio_id), title: String(a.title).slice(0, 120), artist: String(a.display_artist || '').slice(0, 120), ms: Number(a.duration_in_ms) || null, preview: a.download_url || null, cover: a.cover_artwork_thumbnail_uri || a.cover_artwork_thumbnail_url || null }));
}

async function instagram(j: Job, c: Ctx): Promise<Result> {
  const s = { ...j.step };
  const status = async (id: string) => (await get(c, id, 'status_code,status')) as { status_code: string; status?: string };
  const fail = (x: { status_code: string; status?: string }) => new MetaError(`Instagram no pudo procesar el archivo (${x.status || x.status_code}).`, 0, false);
  if (j.format === 'carrusel' && !s.container) {
    s.children ||= [];
    while (s.children.length < j.media.length) {
      const m = j.media[s.children.length]; const u = await c.url(m.path);
      s.children.push((await post(c, `${c.page}/media`, { is_carousel_item: 'true', ...(isVideo(m) ? { media_type: 'VIDEO', video_url: u } : { image_url: u }) })).id); await c.save(s);
    }
    for (const id of s.children) { const x = await status(id); if (['ERROR', 'EXPIRED'].includes(x.status_code)) throw fail(x); if (x.status_code !== 'FINISHED') return { status: 'publicando', step: s, wait: 60 }; }
    s.container = (await post(c, `${c.page}/media`, { media_type: 'CAROUSEL', children: s.children.join(','), caption: j.caption })).id; await c.save(s);
  }
  if (!s.container) {
    const m = j.media[0]; const u = await c.url(m.path); const src = isVideo(m) ? { video_url: u } : { image_url: u };
    const p = j.format === 'historia' ? { media_type: 'STORIES', ...src } : isVideo(m) ? { media_type: 'REELS', ...src, share_to_feed: 'true', caption: j.caption, ...tune(j.audio) } : { ...src, caption: j.caption };
    s.container = (await post(c, `${c.page}/media`, p as Record<string, string>)).id; await c.save(s);
  }
  const x = await status(s.container);
  // Se cortó después de pedir la publicación, pero Instagram confirma que salió.
  if (x.status_code === 'PUBLISHED') return { status: 'publicado', step: s, external_id: null, permalink: null };
  if (['ERROR', 'EXPIRED'].includes(x.status_code)) throw fail(x);
  if (x.status_code !== 'FINISHED') return { status: 'publicando', step: s, wait: 60 };
  s.publishing = true; await c.save(s);
  const id = (await post(c, `${c.page}/media_publish`, { creation_id: s.container })).id;
  let permalink = null; try { permalink = (await get(c, id, 'permalink')).permalink || null; } catch { /* ya salió: el enlace no es indispensable */ }
  return { status: 'publicado', step: s, external_id: id, permalink };
}

async function facebook(j: Job, c: Ctx): Promise<Result> {
  const s = { ...j.step }; const story = j.format === 'historia'; // las historias no llevan texto
  if (!isVideo(j.media[0])) {
    // Facebook no permite preguntar si un intento cortado salió: lo confirma una persona.
    if (s.publishing) return { status: 'revisar', step: s, note: 'Facebook no confirmó si la publicación salió. Mírelo en la página antes de repetirla.' };
    s.photos ||= [];
    while (s.photos.length < j.media.length) { s.photos.push((await post(c, `${c.page}/photos`, { url: await c.url(j.media[s.photos.length].path), published: 'false' })).id); await c.save(s); }
    s.publishing = true; await c.save(s);
    const p: Record<string, string> = story ? { photo_id: s.photos[0] } : { message: j.caption }; if (!story) s.photos.forEach((id: string, i: number) => { p[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
    let id: string;
    try { const r = await post(c, `${c.page}/${story ? 'photo_stories' : 'feed'}`, p); id = story ? String(r.post_id) : r.id; }
    catch (e) {
      if (e instanceof NoAnswer || (e instanceof MetaError && [1, 2].includes(e.code))) return { status: 'revisar', step: s, note: `Facebook no confirmó si la publicación salió (${(e as Error).message}). Mírelo en la página antes de repetirla.` };
      s.publishing = false; await c.save(s); throw e; // Facebook la rechazó: no salió
    }
    let permalink = null; try { permalink = (await get(c, id, 'permalink_url')).permalink_url || null; } catch { /* ya salió */ }
    return { status: 'publicado', step: s, external_id: id, permalink };
  }
  const edge = `${c.page}/${story ? 'video_stories' : 'video_reels'}`;
  if (!s.video) { s.video = (await post(c, edge, { upload_phase: 'start' })).video_id; await c.save(s); }
  if (!s.uploaded) {
    // El archivo pasa directo del almacenamiento a Facebook, sin cargarlo entero en memoria.
    const f = await fetch(await c.url(j.media[0].path)); const size = f.headers.get('content-length');
    if (!f.ok || !f.body || !size) throw new NoAnswer('No se pudo leer el video guardado');
    await call(`${c.upload}/${s.video}`, { method: 'POST', headers: { Authorization: `OAuth ${c.token}`, offset: '0', file_size: size }, body: f.body, duplex: 'half', signal: AbortSignal.timeout(110000) } as RequestInit);
    s.uploaded = true; await c.save(s);
  }
  const phase = async () => (await get(c, s.video, 'status')).status || {};
  if (s.publishing) {
    const st = await phase(); const bad = [st.processing_phase, st.publishing_phase, st.uploading_phase].find((x: any) => x?.status === 'error');
    if (bad || st.video_status === 'error') throw new MetaError(`Facebook no pudo procesar el video${bad?.error?.message ? `: ${bad.error.message}` : ''}.`, 0, false);
    if (st.publishing_phase?.status === 'complete') {
      let permalink = null; try { permalink = (await get(c, s.video, 'permalink_url')).permalink_url || null; } catch { /* ya salió */ }
      return { status: 'publicado', step: s, external_id: null, permalink: permalink?.startsWith('/') ? `https://www.facebook.com${permalink}` : permalink };
    }
    if (s.finished) return { status: 'publicando', step: s, wait: 60 };
    if (st.publishing_phase?.status !== 'not_started') return { status: 'publicando', step: s, wait: 60 };
  }
  s.publishing = true; await c.save(s);
  await post(c, edge, { upload_phase: 'finish', video_id: s.video, ...(story ? {} : { video_state: 'PUBLISHED', description: j.caption }) });
  s.finished = true; await c.save(s);
  return { status: 'publicando', step: s, wait: 60 };
}

export const advance = (j: Job, c: Ctx) => (j.platform === 'instagram' ? instagram(j, c) : facebook(j, c));

export const PUBLISH_SCOPES = ['instagram_basic', 'instagram_content_publish', 'pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
