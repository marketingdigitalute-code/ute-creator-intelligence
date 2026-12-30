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

// TikTok: llamadas y conversión de datos. Dos vías, según la app con la que autorizó cada cuenta:
// · 'display'  → TikTok for Developers (Login Kit + Display API). Funciona en modo Sandbox, sin revisión, hasta 10 cuentas. Métricas básicas.
// · 'business' → API for Business (Accounts API). Requiere aprobación. Agrega alcance, tiempo de visualización y audiencia.
// Sin dependencias de Deno para poder probarlo con node --test.
// Cada cuenta de TikTok autoriza por separado: se guarda un token por cuenta (fila 'tiktok:<open_id>').
export const API = 'https://business-api.tiktok.com/open_api/v1.3';
export const credId = (openId: string) => `tiktok:${openId}`;
export const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// Los campos "extra" exigen permisos o registro de empresa verificado. Si TikTok los rechaza, se repite la consulta solo con los básicos.
export const ACCOUNT_BASIC = ['username', 'display_name', 'followers_count'];
export const ACCOUNT_DAILY = ['daily_new_followers', 'daily_lost_followers'];
export const ACCOUNT_AUDIENCE = ['audience_ages', 'audience_genders', 'audience_countries', 'audience_cities'];
export const ACCOUNT_EXTRA = ['profile_views'];
export const VIDEO_BASIC = ['item_id', 'create_time', 'thumbnail_url', 'share_url', 'caption', 'video_duration', 'video_views', 'likes', 'comments', 'shares'];
export const VIDEO_INSIGHTS = ['media_type', 'reach', 'favorites', 'total_time_watched', 'average_time_watched', 'full_video_watched_rate', 'new_followers'];
export const VIDEO_EXTRA = ['profile_views', 'website_clicks'];

export class TikTokError extends Error { code: number; constructor(path: string, msg: string, code: number) { super(`TikTok ${path}: ${msg} (código ${code})`); this.code = code; } }

export async function tt(path: string, token: string, params: Record<string, unknown>) {
  const u = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  const r = await fetch(u, { headers: { 'Access-Token': token } });
  const body = await r.json();
  if (body.code !== 0) throw new TikTokError(path, body.message, body.code);
  return body.data || {};
}

/** Prueba grupos de campos del más completo al básico. Solo reintenta si TikTok rechaza los campos o permisos, no por token vencido o límite de uso. */
export async function withFallback<T>(sets: string[][], call: (fields: string[]) => Promise<T>, onDrop: (missing: string[], why: string) => void): Promise<{ data: T; fields: string[] }> {
  for (let i = 0; ; i++) {
    try { return { data: await call(sets[i]), fields: sets[i] }; }
    catch (e) {
      const retry = e instanceof TikTokError && [40001, 40002].includes(e.code) && i < sets.length - 1;
      if (!retry) throw e;
      onDrop(sets[i].filter((f) => !sets[i + 1].includes(f)), (e as Error).message);
    }
  }
}

/** Un registro por día. Los días sin total de seguidores se omiten: TikTok tarda 24–48 h y un día guardado no se vuelve a escribir. */
export function mapDaily(accountId: string, info: any) {
  return (info.metrics || []).filter((d: any) => d.date && n(d.followers_count) !== null).map((d: any) => ({
    account_id: accountId, date: d.date, followers: n(d.followers_count), gained: n(d.daily_new_followers), lost: n(d.daily_lost_followers),
    profile_visits: n(d.profile_views), website_clicks: null, account_reach: null, source: 'api', validation: 'validado' }));
}

const GENDER: Record<string, string> = { Female: 'Mujer', Male: 'Hombre', Other: 'Otro' };
/** Distribución de la audiencia en porcentaje (TikTok entrega fracciones: 0.25 = 25 %). No se reparte el resto: las ciudades son solo las principales. */
export function mapAudience(accountId: string, date: string, info: any) {
  const out: any[] = [];
  for (const [field, dimension, key] of [['audience_ages', 'edad', 'age'], ['audience_genders', 'genero', 'gender'], ['audience_countries', 'pais', 'country'], ['audience_cities', 'ciudad', 'city_name']]) {
    for (const x of info[field] || []) {
      const v = n(x.percentage); if (v === null || !x[key]) continue;
      out.push({ account_id: accountId, date, audience_type: 'seguidores', dimension, key: dimension === 'genero' ? GENDER[x[key]] || x[key] : String(x[key]), value_pct: Math.round(v * 1000) / 10, source: 'api' });
    }
  }
  return out;
}

/** Publicación y métricas. "when" es la fecha y hora de Ecuador ya convertida. */
export function mapPost(acc: { id: string; unit_id: string | null }, v: any, when: { date: string; time: string }) {
  return { id: `tt_${v.item_id}`, external_id: String(v.item_id), url: v.share_url || null, platform: 'tiktok', account_id: acc.id, creator_id: null, unit_id: acc.unit_id,
    published_at: when.date, published_time: when.time, title: String(v.caption || '').split('\n')[0].slice(0, 120) || '(sin texto)',
    format: v.media_type === 'PHOTO' ? 'carrusel' : 'tiktok', duration_s: n(v.video_duration), thumbnail_url: v.thumbnail_url || null, source: 'api', dedupe_key: `tiktok|${v.item_id}` };
}
export function mapMetrics(postId: string, capturedAt: string, v: any) {
  const rate = n(v.full_video_watched_rate);
  return { post_id: postId, captured_at: capturedAt, reach: n(v.reach), impressions: null, views: n(v.video_views), views_3s: null,
    avg_watch_s: n(v.average_time_watched), total_watch_s: n(v.total_time_watched), completion_rate: rate === null ? null : Math.round(rate * 1000) / 10,
    likes: n(v.likes), comments: n(v.comments), shares: n(v.shares), saves: n(v.favorites), profile_visits: n(v.profile_views), clicks: n(v.website_clicks),
    leads: null, conversions: null, follows: n(v.new_followers), source: 'api', validation: 'validado' };
}

const norm = (h: string) => String(h || '').trim().replace(/^@/, '').toLowerCase();
/** Cuenta de ARTI que corresponde a la que autorizó: por open_id o, si no, por nombre de usuario. */
export function matchAccount(accounts: any[], openId: string, username: string | null) {
  return accounts.find((a) => a.external_id === openId) || (username ? accounts.find((a) => norm(a.handle) === norm(username)) : null) || null;
}

/** Id del video dentro de un enlace de TikTok (para reconocer publicaciones que ya se habían importado por archivo). */
export const idFromUrl = (url: string | null) => String(url || '').match(/\/(?:video|photo)\/(\d+)/)?.[1] || null;

// ---------- Vía 'display' ----------
export const OPEN_API = 'https://open.tiktokapis.com/v2';
export const DISPLAY_SCOPES = 'user.info.basic,user.info.profile,user.info.stats,video.list';
export const DISPLAY_VIDEO = ['id', 'create_time', 'title', 'video_description', 'duration', 'cover_image_url', 'share_url', 'view_count', 'like_count', 'comment_count', 'share_count'];

/** Pide o renueva el permiso de una cuenta. Devuelve { access_token, refresh_token, expires_in, open_id… }. */
export async function displayToken(params: Record<string, string>) {
  const r = await fetch(`${OPEN_API}/oauth/token/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  const b = await r.json();
  if (!b.access_token) throw new Error(b.error_description || b.error?.message || b.message || 'respuesta sin permiso');
  return b;
}
export async function display(path: string, token: string, fields: string[], body?: Record<string, unknown>) {
  const r = await fetch(`${OPEN_API}/${path}?fields=${fields.join(',')}`, { method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const b = await r.json();
  if (b.error && b.error.code !== 'ok') throw new Error(`TikTok ${path}: ${b.error.message || b.error.code} (${b.error.code})`);
  return b.data || {};
}
/** Lleva un video de la Display API a los nombres de la Accounts API. Lo que esta vía no entrega queda sin dato, nunca en cero. */
export const fromDisplay = (v: any) => ({ item_id: v.id, create_time: v.create_time, caption: v.video_description || v.title, share_url: v.share_url, thumbnail_url: v.cover_image_url,
  video_duration: v.duration, media_type: /\/photo\//.test(v.share_url || '') ? 'PHOTO' : 'VIDEO', video_views: v.view_count, likes: v.like_count, comments: v.comment_count, shares: v.share_count });
export const userFromUrl = (url: string | null) => String(url || '').match(/tiktok\.com\/@([\w.]+)/)?.[1] || null;

// =====================================================================
// tiktok-sync · Métricas orgánicas de TikTok (Display API o Accounts API, según cómo autorizó cada cuenta)
// Trae de cada cuenta autorizada: sus publicaciones con métricas, los seguidores por día
// (hasta 60 días atrás en la primera corrida) y la audiencia. Solo lee: no publica nada.
// Las publicaciones entran sin creador y se asignan en "Etiquetar publicaciones".
// Lo que TikTok no entregue queda como null ("No disponible"), nunca como cero.
//
// Por la vía Display no hay alcance, tiempo de visualización, audiencia ni seguidores de días pasados.
// Secretos: CRON_SECRET y las claves de la app (ver tiktok-auth). Opcional: TIKTOK_LOOKBACK_DAYS (365).
// El token de cada cuenta lo guarda tiktok-auth y aquí se renueva solo.
// =====================================================================

const BUDGET_MS = 110_000; // las funciones de Supabase tienen tiempo limitado: lo que falte sigue en la próxima corrida
const THUMBS_PER_RUN = 60;

async function getAccess(db: any, openId: string) {
  const { data: cred } = await db.from('integration_credentials').select('*').eq('id', credId(openId)).maybeSingle();
  if (!cred) throw new Error('esta cuenta todavía no autorizó la app (docs/INTEGRACIONES.md).');
  const api = cred.meta?.api === 'display' ? 'display' : 'business';
  if (cred.expires_at && new Date(cred.expires_at).getTime() - Date.now() > 10 * 60 * 1000) return { token: cred.access_token, api };
  const save = async (d: any) => {
    const { error } = await db.from('integration_credentials').update({ access_token: d.access_token, refresh_token: d.refresh_token || cred.refresh_token,
      expires_at: new Date(Date.now() + (d.expires_in || 86400) * 1000).toISOString(), updated_at: new Date().toISOString() }).eq('id', cred.id);
    if (error) throw new Error(`no se pudo guardar el permiso renovado: ${error.message}`);
    return { token: d.access_token, api };
  };
  if (api === 'display') {
    let d; try { d = await displayToken({ client_key: Deno.env.get('TIKTOK_CLIENT_KEY') || '', client_secret: Deno.env.get('TIKTOK_CLIENT_SECRET') || '', grant_type: 'refresh_token', refresh_token: cred.refresh_token }); }
    catch (e) { throw new Error(`no se pudo renovar el permiso (${(e as Error).message}). Vuelva a autorizar la cuenta.`); }
    return save(d);
  }
  const r = await fetch(`${API}/tt_user/oauth2/refresh_token/`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: Deno.env.get('TIKTOK_APP_ID'), client_secret: Deno.env.get('TIKTOK_APP_SECRET'), grant_type: 'refresh_token', refresh_token: cred.refresh_token }) });
  const b = await r.json();
  if (b.code !== 0) throw new Error(`no se pudo renovar el permiso (${b.message}). Vuelva a autorizar la cuenta.`);
  return save(b.data);
}

async function syncAccount(db: any, acc: any, today: string, log: any, late: () => boolean) {
  const { token, api } = await getAccess(db, acc.external_id);
  const drop = (what: string) => (missing: string[], why: string) => log.warnings.push(`${acc.handle}: sin ${missing.join(', ')} en ${what} (${why}).`);

  if (api === 'display') await syncFollowers(db, acc, token, today); else await syncProfile(db, acc, token, today, log, drop);

  // Publicaciones, de la más reciente a la más antigua, en páginas de 20
  const from = ecDate(-Number(Deno.env.get('TIKTOK_LOOKBACK_DAYS') || 365));
  let sets = [[...VIDEO_BASIC, ...VIDEO_INSIGHTS, ...VIDEO_EXTRA], [...VIDEO_BASIC, ...VIDEO_INSIGHTS], VIDEO_BASIC];
  const page = async (cursor?: number) => {
    const at = { max_count: 20, ...(cursor ? { cursor } : {}) };
    if (api === 'display') { const d = await display('video/list/', token, DISPLAY_VIDEO, at); return { ...d, videos: (d.videos || []).map(fromDisplay) }; }
    const res = await withFallback(sets, (fields) => tt('business/video/list/', token, { business_id: acc.external_id, fields, ...at }), drop('las publicaciones'));
    sets = sets.slice(sets.indexOf(res.fields)); // no repetir en cada página los campos ya rechazados
    return res.data as any;
  };
  let cursor: number | undefined, more = true;
  // Publicaciones ya cargadas por archivo: se reconocen por su enlace para no contarlas dos veces.
  const { data: old, error: eOld } = await db.from('posts').select('id,url').eq('account_id', acc.id).eq('source', 'import').limit(1000);
  if (eOld) throw new Error(`posts: ${eOld.message}`);
  const imported = new Map((old || []).map((p: any) => [idFromUrl(p.url), p.id]).filter(([k]: any) => k));
  while (more) {
    if (late()) { log.partial = true; log.warnings.push(`${acc.handle}: faltaron publicaciones antiguas por tiempo.`); break; }
    const data: any = await page(cursor);
    const vids = (data.videos || []).map((v: any) => ({ v, when: ecDateTime(Number(v.create_time)) }));
    const keep = vids.filter((x: any) => x.when.date >= from);
    if (keep.length) {
      await insertIgnore(db, 'posts', keep.filter((x: any) => !imported.has(String(x.v.item_id))).map((x: any) => mapPost(acc, x.v, x.when)), 'dedupe_key');
      // La publicación puede existir con otro id (importada antes): se busca por dedupe_key
      const { data: rows, error } = await db.from('posts').select('id,dedupe_key').in('dedupe_key', keep.map((x: any) => `tiktok|${x.v.item_id}`));
      if (error) throw new Error(`posts: ${error.message}`);
      const ids = new Map((rows || []).map((p: any) => [p.dedupe_key, p.id]));
      const idOf = (v: any) => (imported.get(String(v.item_id)) || ids.get(`tiktok|${v.item_id}`)) as string;
      await upsertToday(db, 'post_metrics', keep.filter((x: any) => idOf(x.v)).map((x: any) => mapMetrics(idOf(x.v), today, x.v)), 'post_id,captured_at,source');
      for (const { v } of keep) { if (log.thumbs >= THUMBS_PER_RUN || late()) break; if (await persistThumb(db, `tiktok|${v.item_id}`, v.thumbnail_url)) log.thumbs++; }
      log.posts += keep.length;
    }
    const next = data.cursor;
    more = !!data.has_more && !!next && next !== cursor && !(vids.length && !keep.length); cursor = next;
  }
}

/** Vía Display: solo el total de seguidores de hoy. El historial se arma con las corridas diarias. */
async function syncFollowers(db: any, acc: any, token: string, today: string) {
  const { user } = await display('user/info/', token, ['open_id', 'follower_count']);
  const followers = n(user?.follower_count); if (followers === null) return;
  await insertIgnore(db, 'account_snapshots', [{ account_id: acc.id, date: today, followers, gained: null, lost: null, profile_visits: null, website_clicks: null, account_reach: null, source: 'api', validation: 'validado' }], 'account_id,date,source');
}

/** Vía Business: seguidores por día (hasta 60 días atrás) y audiencia. */
async function syncProfile(db: any, acc: any, token: string, today: string, log: any, drop: (what: string) => (missing: string[], why: string) => void) {
  const core = [...ACCOUNT_BASIC, ...ACCOUNT_DAILY];
  const { data: info } = await withFallback([[...core, ...ACCOUNT_AUDIENCE, ...ACCOUNT_EXTRA], [...core, ...ACCOUNT_AUDIENCE], core, ACCOUNT_BASIC],
    (fields) => tt('business/get/', token, { business_id: acc.external_id, start_date: ecDate(-59), end_date: ecDate(-1), fields }), drop('la cuenta'));
  const daily = mapDaily(acc.id, info);
  await insertIgnore(db, 'account_snapshots', daily, 'account_id,date,source');
  if (!daily.length) log.warnings.push(`${acc.handle}: TikTok todavía no entrega seguidores por día (tarda 24 a 48 horas).`);
  const aud = mapAudience(acc.id, today, info);
  await insertIgnore(db, 'audiences', aud, 'account_id,date,audience_type,dimension,key,source');
  if (!aud.length) log.warnings.push(`${acc.handle}: sin datos de audiencia (TikTok pide al menos 100 seguidores).`);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin(); let runId = '';
  try {
    const who = await authorize(req, db);
    const has = (...ks: string[]) => ks.every((k) => Deno.env.get(k));
    if (!has('TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET') && !has('TIKTOK_APP_ID', 'TIKTOK_APP_SECRET')) return json({ error: 'Faltan las claves de la app de TikTok en Supabase. Ver docs/INTEGRACIONES.md' }, 400);
    runId = await startRun(db, 'tiktok-sync');
    const start = Date.now(), late = () => Date.now() - start > BUDGET_MS; const today = ecDate(0);
    const log: any = { by: who, accounts: 0, posts: 0, thumbs: 0, warnings: [] as string[], errors: [] as string[] };
    const { data: accounts, error } = await db.from('social_accounts').select('*').eq('api_enabled', true).eq('platform', 'tiktok').not('external_id', 'is', null).order('last_sync_at', { ascending: true, nullsFirst: true });
    if (error) throw new Error(`social_accounts: ${error.message}`);
    if (!accounts?.length) log.errors.push('Ninguna cuenta de TikTok autorizada todavía.');
    for (const acc of accounts || []) {
      if (late()) { log.pending = (log.pending || 0) + 1; continue; }
      try { await db.from('social_accounts').update({ last_sync_at: new Date().toISOString() }).eq('id', acc.id); await syncAccount(db, acc, today, log, late); log.accounts++; }
      catch (e) { log.errors.push(`${acc.handle}: ${(e as Error).message}`); }
    }
    await db.from('imports').insert({ dataset: 'api_tiktok', source_id: 'tiktok_business', source: 'api', user_name: who, period_to: today, status: log.errors.length ? 'con_advertencias' : 'validado', rows_ok: log.posts, notes: [...log.errors, ...log.warnings].slice(0, 20).join(' | ') || null });
    await endRun(db, runId, log.errors.length ? (log.accounts ? 'parcial' : 'error') : 'ok', log);
    return json(log);
  } catch (e) {
    if (e instanceof Response) return e;
    if (runId) await endRun(db, runId, 'error', { error: (e as Error).message });
    return json({ error: (e as Error).message }, 500);
  }
});
