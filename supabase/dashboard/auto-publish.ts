// ARCHIVO GENERADO por supabase/dashboard/build.mjs: no editar aquí.
// Utilidades compartidas por los conectores (Deno / Supabase Edge Functions).
// Los tokens se leen de secretos del servidor o de la tabla integration_credentials,
// que no tiene políticas RLS: solo la service_role (este código) puede leerla.
import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
};
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function admin(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY'))!, { auth: { persistSession: false } });
}

/** Solo pueden ejecutar: un administrador autenticado o el programador (cron) con su secreto. */
export async function authorize(req: Request, db: SupabaseClient): Promise<string> {
  const cron = Deno.env.get('CRON_SECRET');
  const hdr = req.headers.get('x-cron-secret');
  if (hdr) {
    if (cron && hdr === cron) return 'cron';
    const { data: ok } = await db.rpc('check_cron_secret', { s: hdr });
    if (ok === true) return 'cron';
  }
  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  if (!token) throw new Response('No autorizado', { status: 401 });
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) throw new Response('No autorizado', { status: 401 });
  const { data: prof } = await db.from('profiles').select('role').eq('id', user.id).single();
  if (prof?.role !== 'admin') throw new Response('Solo administradores pueden sincronizar', { status: 403 });
  return user.email || user.id;
}

/** Fecha local de Ecuador (UTC-5, sin horario de verano). */
export function ecDate(offsetDays = 0): string {
  const d = new Date(Date.now() - 5 * 3600 * 1000 + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}
/** Fecha y hora local de Ecuador (UTC-5, sin horario de verano) desde un timestamp ISO o unix (s). */
export function ecDateTime(ts: string | number): { date: string; time: string } {
  const ms = typeof ts === 'number' ? ts * 1000 : Date.parse(String(ts).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  const iso = new Date(ms - 5 * 3600 * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

export async function startRun(db: SupabaseClient, provider: string) {
  const { data } = await db.from('sync_runs').insert({ provider, status: 'running' }).select().single();
  return data?.id as string;
}
export async function endRun(db: SupabaseClient, id: string, status: string, detail: unknown) {
  await db.from('sync_runs').update({ status, finished_at: new Date().toISOString(), detail }).eq('id', id);
}

/** Inserta sin sobrescribir: las filas que ya existen (misma clave única) se ignoran. */
/** Copia la miniatura de la red al bucket público "thumbs" (las URLs de Meta caducan en días).
 *  Devuelve true si intentó copiarla y false si no hacía falta (así las ya guardadas no gastan el cupo de cada corrida).
 *  Solo la primera vez por publicación; si falla, se deja la URL original y no se rompe la sincronización. */
export async function persistThumb(db: SupabaseClient, dedupeKey: string, src: string | null | undefined): Promise<boolean> {
  if (!src) return false;
  const { data: p } = await db.from('posts').select('id,thumbnail_url').eq('dedupe_key', dedupeKey).single();
  if (!p || String(p.thumbnail_url || '').includes('/storage/v1/object/public/thumbs/')) return false;
  try {
    const r = await fetch(src); if (!r.ok) return true;
    const type = r.headers.get('content-type') || 'image/jpeg'; const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length > 600_000) return true; // una miniatura no debería pesar más; se evita llenar el almacenamiento
    const path = `${p.id}.${type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'}`;
    const up = await db.storage.from('thumbs').upload(path, bytes, { contentType: type, upsert: true, cacheControl: '31536000' });
    if (up.error) return true;
    const url = db.storage.from('thumbs').getPublicUrl(path).data.publicUrl;
    await db.from('posts').update({ thumbnail_url: url }).eq('id', p.id);
  } catch { /* se conserva la URL original */ }
  return true;
}
/** Foto del DÍA EN CURSO: se reemplaza en cada corrida del mismo día (las cifras siguen creciendo).
 *  Las fotos de días anteriores nunca se tocan: el historial sigue siendo de solo inserción. */
export async function upsertToday(db: SupabaseClient, table: string, rows: Record<string, unknown>[], onConflict: string) {
  if (!rows.length) return 0;
  const { error } = await db.from(table).upsert(rows, { onConflict });
  if (error) throw new Error(`${table}: ${error.message}`);
  return rows.length;
}
export async function insertIgnore(db: SupabaseClient, table: string, rows: Record<string, unknown>[], onConflict: string) {
  if (!rows.length) return 0;
  const { error, count } = await db.from(table).upsert(rows, { onConflict, ignoreDuplicates: true, count: 'exact' });
  if (error) throw new Error(`${table}: ${error.message}`);
  return count ?? rows.length;
}

/** Convierte conteos por categoría en porcentajes (0–100). */
export function toPct(pairs: [string, number][]): [string, number][] {
  const tot = pairs.reduce((s, [, v]) => s + v, 0);
  return tot ? pairs.map(([k, v]) => [k, Math.round((v / tot) * 1000) / 10]) : [];
}

/** Unidad de un creador vigente en una fecha (conserva el histórico de reasignaciones). */
export async function unitFor(db: SupabaseClient, acc: { unit_id: string | null; creator_id: string | null }, date: string) {
  if (!acc.creator_id) return acc.unit_id;
  const { data } = await db.from('creator_assignments').select('unit_id,start_date,end_date').eq('creator_id', acc.creator_id).lte('start_date', date).order('start_date', { ascending: false });
  return (data || []).find((a: any) => !a.end_date || a.end_date >= date)?.unit_id ?? null;
}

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

// =====================================================================
// auto-publish · Publica en Instagram y Facebook las piezas que el administrador autorizó, a su hora.
// La llama el programador cada minuto (supabase/auto-publish.sql). Solo toma lo que está en publish_jobs,
// donde únicamente un administrador puede escribir, y publica la copia exacta que se autorizó.
// Con {"mode":"audio"} busca canciones para un reel de Instagram; lo puede usar quien tiene permiso de automatizar en esa cuenta.
// Con {"mode":"check"} revisa token, permisos y cuentas SIN publicar nada (botón "Revisar conexión").
//
// Secretos: META_PUBLISH_TOKEN (token con permisos de publicación; es aparte del que lee métricas),
//           META_GRAPH_VERSION (opcional). CRON_SECRET no hace falta: usa el secreto interno de la base.
// Se despliega SIN verificación de JWT: hace su propio control (administrador o programador).
// =====================================================================

const V = Deno.env.get('META_GRAPH_VERSION') || 'v27.0';
const G = `https://graph.facebook.com/${V}`;
const MAX_TRIES = 5, MAX_WAIT_MIN = 60;

/** Página de Facebook con su token. Para Instagram, la página a la que está vinculada la cuenta. */
async function pages(token: string) {
  const out: any[] = []; let url = `${G}/me/accounts?${new URLSearchParams({ fields: 'id,name,access_token,tasks,instagram_business_account{id}', limit: '100', access_token: token })}`;
  while (url) { const r = await call(url); out.push(...(r.data || [])); url = r.paging?.next || ''; }
  return out;
}
const pageOf = (ps: any[], acc: any) => ps.find((p) => (acc.platform === 'facebook' ? p.id : p.instagram_business_account?.id) === acc.external_id);

/** Cuenta de Instagram en la que esta persona puede automatizar, o null. Misma regla que can_publish() en la base. */
async function mine(db: any, req: Request, id: string) {
  const { data: { user } } = await db.auth.getUser((req.headers.get('Authorization') || '').replace('Bearer ', '')); if (!user) return null;
  const { data: p } = await db.from('profiles').select('role,can_publish,creator_id').eq('id', user.id).maybeSingle(); if (!p) return null;
  if (p.role !== 'admin') {
    if (!p.can_publish || !['analista', 'creador'].includes(p.role)) return null;
    if (p.role === 'creador') { const { data: own } = p.creator_id ? await db.from('creator_accounts').select('account_id').eq('creator_id', p.creator_id).eq('account_id', id).maybeSingle() : { data: null }; if (!own) return null; }
  }
  return (await db.from('social_accounts').select('*').eq('id', id).eq('platform', 'instagram').eq('api_enabled', true).maybeSingle()).data;
}

async function check(db: any, token: string) {
  const perms = (await call(`${G}/me/permissions?${new URLSearchParams({ access_token: token })}`)).data || [];
  const missing = PUBLISH_SCOPES.filter((s) => !perms.some((p: any) => p.permission === s && p.status === 'granted'));
  const ps = await pages(token);
  const { data: accounts } = await db.from('social_accounts').select('id,platform,handle,external_id').eq('api_enabled', true).in('platform', ['instagram', 'facebook']);
  return { missing, accounts: (accounts || []).map((a: any) => { const p = pageOf(ps, a); return { id: a.id, platform: a.platform, handle: a.handle, ok: !!p && (!p.tasks || p.tasks.includes('CREATE_CONTENT')) }; }) };
}

/** Deja la publicación en el historial con creador, tema y etapa ya puestos. meta-sync la reconoce por su clave y solo agrega métricas. */
async function record(db: any, job: any, acc: any, id: string | null, permalink: string | null) {
  const { data: plan } = job.plan_id ? await db.from('content_plan').select('*').eq('id', job.plan_id).maybeSingle() : { data: null };
  let post_id: string | null = null;
  if (id) {
    const key = `${job.platform}|${id}`; const when = ecDateTime(new Date().toISOString());
    const { error } = await db.from('posts').upsert([{ id: `${job.platform === 'instagram' ? 'ig' : 'fb'}_${id}`, external_id: id, url: permalink, platform: job.platform, account_id: job.account_id, creator_id: plan?.creator_id || null, unit_id: acc.unit_id,
      published_at: when.date, published_time: when.time, title: Array.from(job.caption.split('\n')[0]).slice(0, 120).join('') || plan?.title || '(sin texto)', format: job.format, topic: plan?.topic || null, objective: plan?.objective || null, funnel_stage: plan?.funnel_stage || null,
      source: 'api', dedupe_key: key }], { onConflict: 'dedupe_key', ignoreDuplicates: true });
    if (error) console.error('posts', error.message);
    else post_id = (await db.from('posts').select('id').eq('dedupe_key', key).maybeSingle()).data?.id || null;
  }
  if (plan) await db.from('content_plan').update({ status: 'publicado', ...(post_id ? { post_id } : {}) }).eq('id', plan.id);
}

/** Los archivos ya publicados se borran a los 7 días para no llenar el almacenamiento (la publicación sigue en la red). */
async function cleanup(db: any) {
  const { data: old } = await db.from('publish_jobs').select('id,media').eq('status', 'publicado').is('media_cleaned_at', null).lt('published_at', new Date(Date.now() - 7 * 86400000).toISOString()).limit(20);
  for (const j of old || []) {
    const paths = j.media.map((m: any) => m.path); const free: string[] = [];
    for (const p of paths) {
      const { data: use, error } = await db.from('content_plan').select('id,status').contains('media', JSON.stringify([{ path: p }]));
      if (!error && (use || []).every((r: any) => r.status === 'publicado')) free.push(p);
    }
    if (free.length < paths.length) continue; // otra pieza todavía lo necesita
    const { error } = await db.storage.from('plan-media').remove(free);
    if (!error) await db.from('publish_jobs').update({ media_cleaned_at: new Date().toISOString() }).eq('id', j.id);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin();
  try {
    const token = Deno.env.get('META_PUBLISH_TOKEN');
    const body = await req.json().catch(() => ({}));
    if (body.mode === 'audio') {
      const acc = await mine(db, req, String(body.account_id || '')); if (!acc) return json({ error: 'No tiene permiso para automatizar en esta cuenta.' }, 403);
      if (!token) return json({ error: 'Falta el secreto META_PUBLISH_TOKEN en Supabase.' });
      try {
        const page = pageOf(await pages(token), acc); if (!page) return json({ error: 'El token de publicación no tiene acceso a esta cuenta.' });
        return json({ audio: await searchAudio({ page: acc.external_id, token: page.access_token, graph: G }, String(body.q || '').slice(0, 80)) });
      } catch (e) { return json({ error: `Instagram no entregó la música: ${(e as Error).message}` }); }
    }
    await authorize(req, db);
    if (body.mode === 'check') {
      if (!token) return json({ error: 'Falta el secreto META_PUBLISH_TOKEN en Supabase.' });
      try { return json(await check(db, token)); } catch (e) { return json({ error: `Meta respondió: ${(e as Error).message}` }); }
    }
    const { data: jobs, error } = await db.rpc('claim_publish_jobs', { p_limit: 3 });
    if (error) throw new Error(error.message);
    const log: any[] = []; let ps: any[] | null = null;
    const set = async (id: string, v: Record<string, unknown>) => { const { error: e } = await db.from('publish_jobs').update({ ...v, updated_at: new Date().toISOString() }).eq('id', id); if (e) throw new Error(`publish_jobs: ${e.message}`); };
    for (const job of jobs || []) {
      try {
        if (!token) throw new MetaError('Falta el secreto META_PUBLISH_TOKEN en Supabase.', 0, false);
        ps ||= await pages(token);
        const { data: acc } = await db.from('social_accounts').select('*').eq('id', job.account_id).single();
        const page = acc && pageOf(ps, acc);
        if (!page) throw new MetaError('El token de publicación no tiene acceso a esta cuenta.', 0, false);
        if (Date.now() - Date.parse(job.scheduled_at) > MAX_WAIT_MIN * 60000) {
          await set(job.id, job.step.publishing ? { status: 'revisar', last_error: 'La red tarda demasiado en confirmar. Mire en la cuenta si la publicación salió.' } : { status: 'error', last_error: 'La red no terminó de procesar el archivo a tiempo.' });
          log.push({ id: job.id, status: 'tiempo agotado' }); continue;
        }
        const r = await advance(job, { page: acc.external_id, token: page.access_token, graph: G, upload: `https://rupload.facebook.com/video-upload/${V}`,
          save: (step) => set(job.id, { step }),
          url: async (path) => { const { data, error: e } = await db.storage.from('plan-media').createSignedUrl(path, 7200); if (e || !data) throw new MetaError(`No se encontró el archivo guardado (${e?.message || path}).`, 0, false); return data.signedUrl; } });
        if (r.status === 'publicado') {
          await set(job.id, { status: 'publicado', step: r.step, external_id: r.external_id ?? null, permalink: r.permalink ?? null, published_at: new Date().toISOString(), last_error: null });
          try { await record(db, job, acc, r.external_id ?? null, r.permalink ?? null); } catch (e) { console.error('historial', (e as Error).message); } // ya salió: esto no puede marcarla como fallida
        } else await set(job.id, { status: r.status, step: r.step, last_error: r.note || null, next_try_at: new Date(Date.now() + (r.wait || 60) * 1000).toISOString() });
        log.push({ id: job.id, status: r.status });
      } catch (e) {
        const retry = (e instanceof NoAnswer || (e instanceof MetaError && e.transient)) && job.tries + 1 < MAX_TRIES;
        const { data: now } = await db.from('publish_jobs').select('step').eq('id', job.id).single();
        // Si ya se había pedido publicar y no hubo respuesta clara, no se da por fallida: la revisa una persona.
        const unsure = !retry && now?.step?.publishing && !(e instanceof MetaError && !e.transient);
        await set(job.id, { status: retry ? 'publicando' : unsure ? 'revisar' : 'error', tries: job.tries + 1, last_error: (e as Error).message.slice(0, 500), next_try_at: new Date(Date.now() + 60000 * (job.tries + 1)).toISOString() });
        log.push({ id: job.id, status: retry ? 'reintento' : unsure ? 'revisar' : 'error', error: (e as Error).message });
      }
    }
    try { await cleanup(db); } catch (e) { console.error('limpieza', (e as Error).message); }
    return json({ jobs: log });
  } catch (e) {
    if (e instanceof Response) return new Response(e.body, { status: e.status, headers: cors });
    return json({ error: (e as Error).message }, 500);
  }
});
