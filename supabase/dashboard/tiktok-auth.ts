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
// tiktok-auth · Recibe la autorización de cada cuenta de TikTok (redirect URI de la app),
// guarda su token SOLO en el servidor y deja la cuenta conectada en ARTI.
// Se repite una vez por cuenta: cada una tiene su propio token.
// Para empezar se abre  .../tiktok-auth/?conectar=<TIKTOK_STATE>  con la sesión de la cuenta que se quiere conectar.
// Secretos: TIKTOK_REDIRECT_URI, TIKTOK_STATE y las claves de la app:
//   TikTok for Developers (Sandbox o aprobada): TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET
//   API for Business (aprobada):                TIKTOK_APP_ID, TIKTOK_APP_SECRET
// El parámetro state evita que un tercero conecte su propia cuenta.
// Se despliega SIN verificación de JWT: quien llama es TikTok, no un usuario de ARTI.
// =====================================================================

// Texto simple: Supabase no muestra HTML desde sus funciones, y así ningún dato externo se interpreta como código.
const page = (msg: string, ok = true) => new Response(`${ok ? 'LISTO' : 'NO SE PUDO AUTORIZAR'}\n\n${msg}`, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

Deno.serve(async (req) => {
  try {
    const u = new URL(req.url); const env = (k: string) => Deno.env.get(k);
    const q = (k: string) => u.searchParams.get(k);
    const lack = (...ks: string[]) => { const m = ks.filter((k) => !env(k)); return m.length ? page(`Faltan estos secretos en Supabase: ${m.join(', ')}.`, false) : null; };
    const base = lack('TIKTOK_REDIRECT_URI', 'TIKTOK_STATE'); if (base) return base;
    if (q('conectar')) {
      if (q('conectar') !== env('TIKTOK_STATE')) return page('El enlace no es válido. Después de "conectar=" va el valor guardado en TIKTOK_STATE.', false);
      const no = lack('TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'); if (no) return no;
      const go = new URL('https://www.tiktok.com/v2/auth/authorize/');
      for (const [k, v] of Object.entries({ client_key: env('TIKTOK_CLIENT_KEY')!, scope: DISPLAY_SCOPES, response_type: 'code', redirect_uri: env('TIKTOK_REDIRECT_URI')!, state: env('TIKTOK_STATE')!, disable_auto_auth: '1' })) go.searchParams.set(k, v);
      return new Response(null, { status: 302, headers: { Location: go.href } });
    }
    if (q('state') !== env('TIKTOK_STATE')) return page('El parámetro state no coincide. Vuelva a empezar desde el enlace de conexión.', false);
    if (q('error')) return page(`TikTok respondió: ${q('error_description') || q('error')}. Si la app está en Sandbox, revise que esta cuenta esté agregada en Target users.`, false);
    // La API for Business devuelve "auth_code"; TikTok for Developers devuelve solo "code".
    const biz = q('auth_code') || (env('TIKTOK_CLIENT_KEY') ? null : q('code')); const code = biz || q('code');
    if (!code) return page('TikTok no envió el código de autorización. Vuelva a abrir el enlace y acepte los permisos.', false);
    if (!biz) {
      const no = lack('TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'); if (no) return no;
      const d = await displayToken({ client_key: env('TIKTOK_CLIENT_KEY')!, client_secret: env('TIKTOK_CLIENT_SECRET')!, code, grant_type: 'authorization_code', redirect_uri: env('TIKTOK_REDIRECT_URI')! });
      if (!String(d.scope || '').split(',').includes('video.list')) return page('Falta el permiso para ver los videos. Vuelva a abrir el enlace y deje activados todos los permisos.', false);
      let name: string | null = null;
      try { name = (await display('user/info/', d.access_token, ['open_id', 'username'])).user?.username || null; } catch { /* se busca en el enlace de un video */ }
      if (!name) try { name = userFromUrl((await display('video/list/', d.access_token, ['id', 'share_url'], { max_count: 1 })).videos?.[0]?.share_url); } catch { /* se conecta igual */ }
      return await connect({ ...d, refresh_token_expires_in: d.refresh_expires_in }, name, 'display');
    }
    const no = lack('TIKTOK_APP_ID', 'TIKTOK_APP_SECRET'); if (no) return no;
    const r = await fetch(`${API}/tt_user/oauth2/token/`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: env('TIKTOK_APP_ID'), client_secret: env('TIKTOK_APP_SECRET'), grant_type: 'authorization_code', auth_code: code, redirect_uri: env('TIKTOK_REDIRECT_URI') }) });
    const b = await r.json();
    if (b.code !== 0) return page(`TikTok respondió: ${b.message}`, false);
    const d = b.data;
    let username: string | null = null;
    try { username = (await tt('business/get/', d.access_token, { business_id: d.open_id, fields: ['username', 'display_name'] })).username || null; } catch { /* se conecta igual; el nombre se corrige en Configuración */ }
    return await connect(d, username, 'business');
  } catch (e) { return page((e as Error).message, false); }
});

/** Guarda el permiso en el servidor y conecta (o crea) la cuenta en ARTI. */
async function connect(d: any, username: string | null, api: 'display' | 'business') {
  const db = admin(); const now = Date.now();
  const { error } = await db.from('integration_credentials').upsert({ id: credId(d.open_id), access_token: d.access_token, refresh_token: d.refresh_token,
    expires_at: new Date(now + (d.expires_in || 86400) * 1000).toISOString(),
    meta: { api, username, scope: d.scope || null, refresh_expires_at: d.refresh_token_expires_in ? new Date(now + d.refresh_token_expires_in * 1000).toISOString() : null }, updated_at: new Date(now).toISOString() });
  if (error) return page(`No se pudo guardar el permiso: ${error.message}`, false);
  const { data: accounts, error: e1 } = await db.from('social_accounts').select('id,handle,external_id').eq('platform', 'tiktok');
  if (e1) return page(`El permiso quedó guardado, pero no se pudo leer la lista de cuentas: ${e1.message}`, false);
  const acc = matchAccount(accounts || [], d.open_id, username);
  const res = acc ? await db.from('social_accounts').update({ external_id: d.open_id, api_enabled: true }).eq('id', acc.id)
    : await db.from('social_accounts').insert({ id: `acc_tt_${crypto.randomUUID().slice(0, 8)}`, platform: 'tiktok', handle: username || `tiktok_${String(d.open_id).slice(-6)}`, owner_type: 'institucional', external_id: d.open_id, api_enabled: true, source: 'manual' });
  if (res.error) return page(`El permiso quedó guardado, pero no se pudo conectar la cuenta en ARTI: ${res.error.message}`, false);
  return page(`${username ? '@' + username : 'La cuenta'} quedó conectada${acc ? '' : ' y se creó en ARTI: asígnele su facultad en Configuración > Cuentas'}.\nPara traer los datos ya: Configuración > Integraciones API > TikTok > Sincronizar ahora.`);
}
